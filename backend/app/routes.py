import os
import uuid
import shutil
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, BackgroundTasks
from fastapi.responses import FileResponse
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr

from app.database import get_db
from app.auth import get_password_hash, verify_password, create_access_token, get_current_user
from app.config import settings
from app.models import User, Goal, Conversation, Transcript, Insight, Pattern, ActionItem
from app.tasks import process_audio_pipeline

router = APIRouter()

# --- SCHEMAS ---

class UserRegister(BaseModel):
    email: EmailStr
    password: str
    full_name: Optional[str] = None

class Token(BaseModel):
    access_token: str
    token_type: str

class GoalCreate(BaseModel):
    title: str
    target_roles: List[str] = []
    target_companies: List[str] = []
    skills_to_build: List[str] = []

class GoalResponse(BaseModel):
    id: uuid.UUID
    title: str
    target_roles: List[str]
    target_companies: List[str]
    skills_to_build: List[str]
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True

class ConversationResponse(BaseModel):
    id: uuid.UUID
    title: str
    interviewee_name: str
    interviewee_role: Optional[str] = None
    interviewee_company: Optional[str] = None
    date: datetime
    status: str
    created_at: datetime

    class Config:
        from_attributes = True

class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str

class TranscriptResponse(BaseModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    raw_text: str
    segments: List[TranscriptSegment]

    class Config:
        from_attributes = True

class InsightResponse(BaseModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    category: str
    content: str
    created_at: datetime

    class Config:
        from_attributes = True

class ActionItemResponse(BaseModel):
    id: uuid.UUID
    conversation_id: Optional[uuid.UUID] = None
    task: str
    due_date: Optional[datetime] = None
    status: str
    linked_goal_id: Optional[uuid.UUID] = None

    class Config:
        from_attributes = True

class PatternResponse(BaseModel):
    id: uuid.UUID
    title: str
    description: str
    pattern_type: str
    source_conversations: List[uuid.UUID]
    is_archived: bool

    class Config:
        from_attributes = True

class IntelligenceResponse(BaseModel):
    insights: List[InsightResponse]
    action_items: List[ActionItemResponse]
    patterns: List[PatternResponse]

class ActionItemUpdate(BaseModel):
    status: str  # 'todo', 'completed'


# --- ENDPOINTS ---

# 1. Auth Endpoints
@router.post("/auth/register", response_model=Token)
def register(user_data: UserRegister, db: Session = Depends(get_db)):
    db_user = db.query(User).filter(User.email == user_data.email).first()
    if db_user:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    hashed_pwd = get_password_hash(user_data.password)
    user = User(
        email=user_data.email,
        password_hash=hashed_pwd,
        full_name=user_data.full_name
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    access_token = create_access_token(data={"sub": str(user.id)})
    return {"access_token": access_token, "token_type": "bearer"}

@router.post("/auth/login", response_model=Token)
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == form_data.username).first()
    if not user or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(status_code=400, detail="Incorrect email or password")
    
    access_token = create_access_token(data={"sub": str(user.id)})
    return {"access_token": access_token, "token_type": "bearer"}


# 2. Goals Endpoints
@router.get("/goals", response_model=List[GoalResponse])
def get_goals(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(Goal).filter(Goal.user_id == current_user.id).order_by(Goal.created_at.desc()).all()

@router.post("/goals", response_model=GoalResponse)
def create_goal(goal_data: GoalCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    goal = Goal(
        user_id=current_user.id,
        title=goal_data.title,
        target_roles=goal_data.target_roles,
        target_companies=goal_data.target_companies,
        skills_to_build=goal_data.skills_to_build
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal

@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(goal_id: uuid.UUID, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    goal = db.query(Goal).filter(Goal.id == goal_id, Goal.user_id == current_user.id).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    db.delete(goal)
    db.commit()
    return


# 3. Conversations & Upload
@router.post("/conversations/upload", response_model=ConversationResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_conversation(
    background_tasks: BackgroundTasks,
    title: str = Form(...),
    interviewee_name: str = Form(...),
    interviewee_role: Optional[str] = Form(None),
    interviewee_company: Optional[str] = Form(None),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Save the file locally
    file_id = uuid.uuid4()
    extension = os.path.splitext(file.filename)[1] or ".wav"
    local_filename = f"{file_id}{extension}"
    local_filepath = os.path.join(settings.UPLOAD_DIR, local_filename)

    with open(local_filepath, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    # Save conversation metadata
    conversation = Conversation(
        user_id=current_user.id,
        title=title,
        interviewee_name=interviewee_name,
        interviewee_role=interviewee_role,
        interviewee_company=interviewee_company,
        audio_file_path=local_filepath,
        status="pending"
    )
    db.add(conversation)
    db.commit()
    db.refresh(conversation)

    # Trigger async pipeline task via FastAPI background tasks thread
    if background_tasks:
        background_tasks.add_task(process_audio_pipeline, str(conversation.id))
    else:
        # Fallback to direct call if for some reason background_tasks injector is missing
        process_audio_pipeline(str(conversation.id))

    return conversation

@router.get("/conversations", response_model=List[ConversationResponse])
def get_conversations(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(Conversation).filter(Conversation.user_id == current_user.id).order_by(Conversation.date.desc()).all()

@router.get("/conversations/{conversation_id}", response_model=ConversationResponse)
def get_conversation(conversation_id: uuid.UUID, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    convo = db.query(Conversation).filter(Conversation.id == conversation_id, Conversation.user_id == current_user.id).first()
    if not convo:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return convo

@router.get("/conversations/{conversation_id}/transcript", response_model=TranscriptResponse)
def get_transcript(conversation_id: uuid.UUID, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    convo = db.query(Conversation).filter(Conversation.id == conversation_id, Conversation.user_id == current_user.id).first()
    if not convo:
        raise HTTPException(status_code=404, detail="Conversation not found")
    
    transcript = db.query(Transcript).filter(Transcript.conversation_id == conversation_id).first()
    if not transcript:
        raise HTTPException(status_code=404, detail="Transcript processing not completed yet")
    return transcript

@router.get("/conversations/file/{filename}")
def get_audio_file(filename: str):
    """Serve uploaded audio recording files directly for frontend player integration."""
    file_path = os.path.join(settings.UPLOAD_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(file_path)


# 4. Intelligence Hub Endpoints
@router.get("/intelligence", response_model=IntelligenceResponse)
def get_intelligence(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    insights = db.query(Insight).filter(Insight.user_id == current_user.id).order_by(Insight.created_at.desc()).all()
    action_items = db.query(ActionItem).filter(ActionItem.user_id == current_user.id).order_by(ActionItem.created_at.desc()).all()
    patterns = db.query(Pattern).filter(Pattern.user_id == current_user.id).order_by(Pattern.created_at.desc()).all()

    return {
        "insights": insights,
        "action_items": action_items,
        "patterns": patterns
    }

@router.patch("/action-items/{action_id}", response_model=ActionItemResponse)
def update_action_item(
    action_id: uuid.UUID,
    update_data: ActionItemUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    action = db.query(ActionItem).filter(ActionItem.id == action_id, ActionItem.user_id == current_user.id).first()
    if not action:
        raise HTTPException(status_code=404, detail="Action item not found")
    
    action.status = update_data.status
    db.commit()
    db.refresh(action)
    return action
