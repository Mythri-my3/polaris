import json
import os
import re
import traceback
import uuid
import openai
from sqlalchemy.orm import Session
from faster_whisper import WhisperModel

from app.config import settings
from app.database import SessionLocal
from app.models import Conversation, Transcript, Goal, Insight, ActionItem, Pattern

# Initialize OpenAI client targeting local Ollama instance
ollama_client = openai.OpenAI(
    base_url=settings.OLLAMA_API_URL,
    api_key="ollama"  # Required by API, but ignored by Ollama
)

def get_whisper_model():
    # Load model dynamically when task runs
    return WhisperModel("base", device="cpu", compute_type="float32")

def get_embedding(text: str) -> list[float]:
    """Fetch vector embedding using local Ollama nomic-embed-text model (768 dimensions)"""
    try:
        response = ollama_client.embeddings.create(
            model=settings.OLLAMA_EMBEDDING_MODEL,
            input=text
        )
        return response.data[0].embedding
    except Exception as e:
        print(f"Error fetching embedding from Ollama: {e}")
        # Return fallback mock 768-dim zero vector so database inserts don't crash
        return [0.0] * 768

def clean_json_response(raw_text: str) -> dict:
    """Helper to extract and clean JSON from Ollama responses."""
    # Find JSON blocks wrapped in markdown ```json ... ```
    match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw_text, re.DOTALL)
    if match:
        raw_text = match.group(1)
    
    raw_text = raw_text.strip()
    
    try:
        return json.loads(raw_text)
    except json.JSONDecodeError:
        start_idx = raw_text.find('{')
        end_idx = raw_text.rfind('}')
        if start_idx != -1 and end_idx != -1:
            try:
                return json.loads(raw_text[start_idx:end_idx + 1])
            except Exception:
                pass
        raise ValueError(f"Ollama returned invalid JSON: {raw_text[:200]}...")


def process_audio_pipeline(conversation_id: str):
    """Pipeline Stage 1: Local Whisper audio transcription"""
    db: Session = SessionLocal()
    conversation = None
    try:
        conversation = db.query(Conversation).filter(Conversation.id == uuid.UUID(conversation_id)).first()
        if not conversation:
            print(f"Conversation {conversation_id} not found.")
            return
        
        conversation.status = "transcribing"
        db.commit()

        audio_path = conversation.audio_file_path
        if not audio_path or not os.path.exists(audio_path):
            raise FileNotFoundError(f"Audio file path not found: {audio_path}")

        print(f"Starting local Whisper transcription for {conversation_id}...")
        model = get_whisper_model()
        segments, info = model.transcribe(audio_path, beam_size=5)

        raw_text_parts = []
        transcript_segments = []
        
        for segment in segments:
            raw_text_parts.append(segment.text)
            transcript_segments.append({
                "start": round(segment.start, 2),
                "end": round(segment.end, 2),
                "text": segment.text.strip()
            })

        raw_text = " ".join(raw_text_parts)
        
        # Save transcript
        transcript = Transcript(
            conversation_id=conversation.id,
            raw_text=raw_text,
            segments=transcript_segments
        )
        db.add(transcript)
        
        # Advance status
        conversation.status = "analyzing"
        db.commit()
        print(f"Transcription finished for {conversation_id}. Moving to AI analysis.")

        # Trigger Stage 2 synchronously in this thread
        analyze_conversation_insights_pipeline(conversation_id)

    except Exception as e:
        print(f"Failed in process_audio_pipeline for {conversation_id}: {e}")
        traceback.print_exc()
        if conversation:
            db.rollback()
            # Reload conversation inside a safe block
            try:
                conversation = db.query(Conversation).filter(Conversation.id == uuid.UUID(conversation_id)).first()
                conversation.status = "failed"
                db.commit()
            except Exception:
                pass
    finally:
        db.close()


def analyze_conversation_insights_pipeline(conversation_id: str):
    """Pipeline Stage 2: Local AI insights & goals mapping using Ollama"""
    db: Session = SessionLocal()
    conversation = None
    try:
        conversation = db.query(Conversation).filter(Conversation.id == uuid.UUID(conversation_id)).first()
        if not conversation:
            print(f"Conversation {conversation_id} not found.")
            return

        transcript = db.query(Transcript).filter(Transcript.conversation_id == conversation.id).first()
        if not transcript:
            raise ValueError(f"Transcript for conversation {conversation_id} not found.")

        # Query active user goals
        goals = db.query(Goal).filter(Goal.user_id == conversation.user_id, Goal.is_active == True).all()
        goals_context = "\n".join([
            f"- Goal: {g.title} (Target Roles: {g.target_roles}, Target Companies: {g.target_companies}, Skills: {g.skills_to_build}, ID: {g.id})"
            for g in goals
        ])

        print(f"Requesting insights from Ollama for conversation {conversation_id}...")
        prompt = f"""
You are an expert career strategist. Analyze the following transcript of an informational interview and map it to the user's career goals.

User's Active Goals:
<user_goals>
{goals_context if goals_context else "No active goals defined. Extract general career-relevant insights."}
</user_goals>

Conversation Transcript:
<transcript>
{transcript.raw_text}
</transcript>

Extract:
1. Core insights/advice mentioned by the interviewee. Group into categories: 'career_advice', 'company_culture', 'tech_stack', 'interview_tip', 'other'.
2. Action items mentioned during the conversation (tasks the user should do, like read a book, contact someone, practice a skill). If the action matches one of the User's Active Goals, supply the corresponding goal UUID.

Response format must be raw JSON matching this structure:
{{
  "category_insights": [
    {{
      "category": "career_advice",
      "content": "Advice detail..."
    }}
  ],
  "action_items": [
    {{
      "task": "Action description...",
      "due_date": "YYYY-MM-DD or null",
      "linked_goal_id": "goal-uuid-string-or-null"
    }}
  ]
}}

Provide ONLY the JSON response. Do not explain the output.
"""
        
        response = ollama_client.chat.completions.create(
            model=settings.OLLAMA_MODEL,
            messages=[
                {"role": "system", "content": "You are a professional career intelligence engine that outputs JSON only."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.2
        )
        
        raw_reply = response.choices[0].message.content
        result_json = clean_json_response(raw_reply)

        # 1. Save Category Insights & Generate Vector Embeddings
        for insight_data in result_json.get("category_insights", []):
            content = insight_data.get("content", "")
            category = insight_data.get("category", "other")
            if not content:
                continue
            
            # Generate embedding locally
            vector = get_embedding(content)
            
            insight = Insight(
                conversation_id=conversation.id,
                user_id=conversation.user_id,
                category=category,
                content=content,
                embedding=vector
            )
            db.add(insight)

        # 2. Save Action Items
        for action_data in result_json.get("action_items", []):
            task_desc = action_data.get("task", "")
            if not task_desc:
                continue
            
            linked_goal_id = None
            goal_id_str = action_data.get("linked_goal_id")
            if goal_id_str:
                try:
                    linked_goal_id = uuid.UUID(goal_id_str)
                except ValueError:
                    pass
            
            due_date = None
            due_date_str = action_data.get("due_date")
            if due_date_str:
                from datetime import datetime
                try:
                    due_date = datetime.strptime(due_date_str, "%Y-%m-%d")
                except ValueError:
                    pass

            action = ActionItem(
                user_id=conversation.user_id,
                conversation_id=conversation.id,
                task=task_desc,
                due_date=due_date,
                status="todo",
                linked_goal_id=linked_goal_id
            )
            db.add(action)

        # Update status
        conversation.status = "completed"
        db.commit()
        print(f"Insights analysis completed for {conversation_id}.")

        # Trigger Stage 3 synchronously in this thread
        synthesize_user_patterns_pipeline(str(conversation.user_id))

    except Exception as e:
        print(f"Failed in analyze_conversation_insights_pipeline for {conversation_id}: {e}")
        traceback.print_exc()
        if conversation:
            db.rollback()
            try:
                conversation = db.query(Conversation).filter(Conversation.id == uuid.UUID(conversation_id)).first()
                conversation.status = "failed"
                db.commit()
            except Exception:
                pass
    finally:
        db.close()


def synthesize_user_patterns_pipeline(user_id: str):
    """Pipeline Stage 3: Cross-conversation synthesis of intelligence patterns"""
    db: Session = SessionLocal()
    try:
        user_uuid = uuid.UUID(user_id)
        
        # Fetch all completed conversations and their insights
        conversations = db.query(Conversation).filter(
            Conversation.user_id == user_uuid,
            Conversation.status == "completed"
        ).all()
        
        if len(conversations) < 2:
            print(f"Not enough conversations ({len(conversations)}) to perform cross-conversation synthesis.")
            return

        insights = db.query(Insight).filter(Insight.user_id == user_uuid).all()
        goals = db.query(Goal).filter(Goal.user_id == user_uuid, Goal.is_active == True).all()

        # Build prompt context
        goals_text = "\n".join([f"- {g.title}" for g in goals])
        
        conversations_map = {c.id: f"Chat with {c.interviewee_name} ({c.interviewee_role} @ {c.interviewee_company})" for c in conversations}
        
        insights_text = ""
        for ins in insights:
            source_info = conversations_map.get(ins.conversation_id, "Unknown source")
            insights_text += f"- [{source_info} | ID: {ins.conversation_id}]: {ins.content}\n"

        prompt = f"""
You are an advanced career intelligence engine. Your goal is to analyze advice across multiple informational interviews to extract trends, consensus, contradictions, or gaps in the user's career path.

User's Goals:
{goals_text if goals_text else "General career development."}

List of Insights from Interviews:
{insights_text}

Look for:
1. Consensus: Similar advice given by multiple people.
2. Contradiction: Conflicting advice or opinions.
3. Skill Gap: Important topics the user hasn't asked about but are critical.
4. Trend: Rising industry patterns mentioned by multiple sources.

Output a JSON object with this exact structure:
{{
  "patterns": [
    {{
      "title": "Short title describing the pattern...",
      "description": "Elaborate description synthesizing who said what...",
      "pattern_type": "consensus", // Choose: 'consensus', 'contradiction', 'skill_gap', 'trend'
      "source_conversations": ["uuid-1", "uuid-2"]
    }}
  ]
}}

Ensure source_conversations array contains actual UUIDs from the insights context provided above.
Provide ONLY the JSON response. Do not explain the output.
"""
        print(f"Requesting pattern synthesis from Ollama for user {user_id}...")
        response = ollama_client.chat.completions.create(
            model=settings.OLLAMA_MODEL,
            messages=[
                {"role": "system", "content": "You are a professional career intelligence engine that outputs JSON only."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.3
        )

        raw_reply = response.choices[0].message.content
        result_json = clean_json_response(raw_reply)

        # Clear existing patterns to replace with fresh synthesized ones
        db.query(Pattern).filter(Pattern.user_id == user_uuid).delete()

        for pattern_data in result_json.get("patterns", []):
            title = pattern_data.get("title", "")
            description = pattern_data.get("description", "")
            pattern_type = pattern_data.get("pattern_type", "trend")
            source_ids_str = pattern_data.get("source_conversations", [])
            
            if not title or not description:
                continue

            # Parse string UUIDs
            source_uuids = []
            for sid in source_ids_str:
                try:
                    source_uuids.append(uuid.UUID(sid))
                except ValueError:
                    pass

            pattern = Pattern(
                user_id=user_uuid,
                title=title,
                description=description,
                pattern_type=pattern_type,
                source_conversations=source_uuids
            )
            db.add(pattern)

        db.commit()
        print(f"Pattern synthesis complete for user {user_id}.")

    except Exception as e:
        print(f"Failed in synthesize_user_patterns_pipeline for user {user_id}: {e}")
        traceback.print_exc()
    finally:
        db.close()
