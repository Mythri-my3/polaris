# Technical Blueprint & Stack Rules: Memos

This file defines the technical blueprint, architecture guidelines, design tokens, and LLM orchestration patterns for the Memos project.

---

## 1. Expo & React Native (iOS) Blueprint

### Routing & Structure (Expo Router V3)
We use filesystem-based routing via `expo-router`. The folder layout must follow:

```
app/
├── (auth)/
│   ├── login.tsx
│   └── register.tsx
├── (tabs)/
│   ├── _layout.tsx
│   ├── index.tsx          # Dashboard (Goals, Recent Conversations)
│   ├── conversations.tsx  # Conversation list
│   └── intelligence.tsx   # Cross-conversation patterns & insights
├── conversation/
│   ├── [id].tsx           # Conversation detail, audio player, transcript
│   └── record.tsx         # Audio recording interface
└── _layout.tsx            # Root configuration (Providers, Auth Guard)
```

### State Management & Data Fetching
- **Client State**: Simple component state and React Context for lightweight globals (e.g., Audio player queue state, active recording state).
- **Server State**: We will use React Query (`@tanstack/react-query`) for fetching, caching, and synchronizing data with the FastAPI backend. This provides automatic caching, background refetching, and query mutations.
- **Supabase Authentication**: Manage Session state at the root `_layout.tsx` using Supabase's JS SDK `onAuthStateChange`. Redirect unauthenticated users to `(auth)/login`.

---

## 2. Design System & UX Rules

Memos requires a dark, calming, and high-fidelity visual aesthetic.

### Color Palette
- **Primary Background**: `#0D0D0E` (Near-black, deep charcoal)
- **Secondary Background**: `#161618` (Card background, inputs, dividers)
- **Primary Text**: `#F1F1F3` (Crisp off-white)
- **Secondary Text**: `#8E8E93` (Cool gray for captions, secondary details)
- **Border / Outline**: `#2C2C2E`
- **Accent Color**: `#BFFF00` (Acid Green, used *only* for primary CTA states, focus outlines, or critical highlights. Do not over-use)
- **Warning / Error**: `#FF453A` (System red)

### Typography
- **Headings**: Modern sans-serif with slight tracking adjustments. Font family: `System` or imported Google Font `Outfit` or `Inter`.
- **Body**: High readability, `Inter` or `System` font, letter spacing adjusted for dark mode readability.

### Styling Implementation
- Utilize `react-native-reanimated` for smooth micro-animations.
- Use `expo-blur` for iOS glassmorphism (e.g., bottom tab bar background blur with absolute positioning).

### UI Principles
1. **Calm & High Contrast**: Keep margins generous. Use borders instead of shadows to separate cards (shadows look muddy on near-black backgrounds).
2. **Minimalist Accents**: A maximum of 5% of screen real estate should contain the Acid Green `#BFFF00` color. Use it for:
   - Record Button glowing ring.
   - Highlights on the active word in the transcript player.
   - Primary buttons.

---

## 3. FastAPI + Celery Async Pipeline

To handle heavy file uploads, long Whisper transcription steps, and nested LLM analysis, we offload all media and AI work to a background worker.

```
                  Client                   FastAPI                   Redis                   Celery
                    │                         │                        │                       │
                    │─── POST /upload ───────>│                        │                       │
                    │    (Metadata & Audio)   │                        │                       │
                    │                         │─── Enqueue Task ──────>│                       │
                    │                         │                        │                       │
                    │<── 202 Accepted ────────│                        │                       │
                    │    (Job UUID)           │                        │                       │
                    │                         │                        │─── Pop Task ─────────>│
                    │                         │                        │                       │
                    │                         │                        │                       │─── Whisper Transcription ──┐
                    │                         │                        │                       │                            │
                    │                         │                        │                       │<── Return Text ────────────┘
                    │                         │                        │                       │
                    │                         │                        │                       │─── Claude Goal Mapping ────┐
                    │                         │                        │                       │                            │
                    │                         │                        │                       │<── Return Structured JSON ─┘
                    │                         │                        │                       │
                    │                         │                        │                       │─── Write DB Results ───────┐
                    │                         │                        │                       │                            │
                    │                         │                        │                       │<── Update Supabase Status ─┘
                    │                         │                        │                       │
                    │<── DB Status Polling / ─┼────────────────────────┼───────────────────────│
                    │    Realtime Channel     │                        │                       │
```

### Task Pipeline Stages
1. **Enqueueing**: Client POSTs audio. FastAPI updates row status to `transcribing` and triggers Celery task.
2. **Task Stage 1: Transcription (`tasks.process_audio`)**:
   - Downloads audio payload from Supabase Storage.
   - Dispatches audio to OpenAI Whisper API.
   - Saves raw text to `transcripts` table.
   - Updates status to `analyzing`.
3. **Task Stage 2: Intent & Goals Matching (`tasks.analyze_transcript`)**:
   - Queries user's active goals from the database.
   - Calls Claude API with raw transcript and user's goals.
   - Claude returns structured insights (parsed and stored in `insights` and `action_items`).
4. **Task Stage 3: Cross-Conversation Synthesis (`tasks.synthesize_patterns`)**:
   - Queries past transcripts/insights for the same user.
   - Sends the current conversation insights + historical insights to Claude.
   - Detects consensus/contradiction patterns.
   - Updates `patterns` table.
   - Updates status to `completed`.

---

## 4. Claude API Prompt Engineering & Schema Structures

We instruct Claude using strict XML tag isolation and request responses in JSON format matching our database definitions.

### Conversation Analysis Prompt (Claude 3.5 Sonnet)
```python
ANALYSIS_SYSTEM_PROMPT = """
You are an expert career strategist and executive coach. Your task is to analyze an informational interview transcript and map the findings directly to the user's career goals.

Analyze the user's goals:
<user_goals>
{user_goals}
</user_goals>

Here is the conversation transcript:
<transcript>
{transcript}
</transcript>

You must output a single JSON object containing:
1. `category_insights`: An array of objects containing `category` ('career_advice', 'company_culture', 'tech_stack', 'interview_tip', 'other'), and `content` (highly specific, actionable advice/notes).
2. `action_items`: An array of concrete, achievable tasks extracted from the chat, linked to a specific goal if applicable.
3. `mentioned_entities`: Any companies or roles discussed that match or could match goals.

Rules:
- Be concise. Focus on high-signal content. Avoid general pleasantries.
- Ensure all items directly relate to the user's goals or expand their career context.

Response Format (JSON ONLY):
{
  "category_insights": [
    { "category": "career_advice", "content": "..." }
  ],
  "action_items": [
    { "task": "...", "due_date": "YYYY-MM-DD", "linked_goal_id": "..." }
  ]
}
"""
```

### Cross-Conversation Synthesis Prompt (Claude 3.5 Sonnet)
This prompt runs across multiple transcripts to synthesize intelligence.
```python
SYNTHESIS_SYSTEM_PROMPT = """
You are an advanced career intelligence engine. You are looking at a history of multiple informational interviews conducted by the user.

Here are the user's career goals:
<user_goals>
{user_goals}
</user_goals>

Here are the insights and summaries of past conversations:
<historical_insights>
{historical_insights}
</historical_insights>

And here is the newly added conversation insights:
<new_insight>
{new_insight}
</new_insight>

Your task is to identify deep patterns across these conversations. Specifically look for:
1. Consensus: Multiple interviewees suggesting the same path, resource, or skill.
2. Contradictions: Conflicting advice or descriptions of company culture/tech stacks.
3. Hidden Gaps: Crucial career skills or company realities that the user has NOT asked about but needs to address.

Response Format (JSON ONLY):
{
  "patterns": [
    {
      "title": "Consensus on learning Go for Stripe systems teams",
      "description": "Both Jane and Alex suggested prioritizing Go concurrency patterns over Kubernetes setups to pass Stripe's system design phase.",
      "pattern_type": "consensus",
      "source_conversations": ["uuid-1", "uuid-2"]
    }
  ]
}
"""
```

---

## 5. Security & Isolation Rules

- **Row Level Security (RLS)**: Must be enabled on all Supabase tables. Queries from the React Native app must use authenticated user context (`auth.uid()`).
- **Secrets Management**: Never commit OpenAI or Anthropic API keys to source. Use Supabase vaults or environmental variables (`.env`) in FastAPI.
- **FastAPI Auth**: Validate JWTs issued by Supabase Auth using a custom FastAPI dependency (`get_current_user`).
