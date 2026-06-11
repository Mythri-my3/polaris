import uuid
from sqlalchemy import Column, String, Boolean, DateTime, ForeignKey, Text, func, JSON
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    full_name = Column(String(255))
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    goals = relationship("Goal", back_populates="user", cascade="all, delete-orphan")
    conversations = relationship("Conversation", back_populates="user", cascade="all, delete-orphan")
    insights = relationship("Insight", back_populates="user", cascade="all, delete-orphan")
    patterns = relationship("Pattern", back_populates="user", cascade="all, delete-orphan")
    action_items = relationship("ActionItem", back_populates="user", cascade="all, delete-orphan")


class Goal(Base):
    __tablename__ = "goals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
    title = Column(Text, nullable=False)
    
    # Generic JSON columns for SQLite + PostgreSQL compatibility
    target_roles = Column(JSON, default=[])
    target_companies = Column(JSON, default=[])
    skills_to_build = Column(JSON, default=[])
    
    is_active = Column(Boolean, default=True, nullable=False)

    user = relationship("User", back_populates="goals")
    action_items = relationship("ActionItem", back_populates="linked_goal")


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
    title = Column(Text, nullable=False)
    interviewee_name = Column(Text, nullable=False)
    interviewee_role = Column(Text)
    interviewee_company = Column(Text)
    date = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    audio_file_path = Column(Text)
    status = Column(String(50), default="pending", nullable=False) # pending, transcribing, analyzing, completed, failed

    user = relationship("User", back_populates="conversations")
    transcript = relationship("Transcript", uselist=False, back_populates="conversation", cascade="all, delete-orphan")
    insights = relationship("Insight", back_populates="conversation", cascade="all, delete-orphan")
    action_items = relationship("ActionItem", back_populates="conversation", cascade="all, delete-orphan")


class Transcript(Base):
    __tablename__ = "transcripts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id = Column(UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), unique=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    raw_text = Column(Text, nullable=False)
    segments = Column(JSON, default=[])

    conversation = relationship("Conversation", back_populates="transcript")


class Insight(Base):
    __tablename__ = "insights"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id = Column(UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    category = Column(String(50), nullable=False) # career_advice, company_culture, tech_stack, interview_tip, other
    content = Column(Text, nullable=False)
    
    # Store embedding array as JSON for platform-agnostic SQLite/Postgres running
    embedding = Column(JSON) 

    user = relationship("User", back_populates="insights")
    conversation = relationship("Conversation", back_populates="insights")


class Pattern(Base):
    __tablename__ = "patterns"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
    title = Column(Text, nullable=False)
    description = Column(Text, nullable=False)
    pattern_type = Column(String(50), nullable=False) # consensus, contradiction, skill_gap, trend
    source_conversations = Column(JSON, nullable=False, default=[])
    is_archived = Column(Boolean, default=False, nullable=False)

    user = relationship("User", back_populates="patterns")


class ActionItem(Base):
    __tablename__ = "action_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    conversation_id = Column(UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    task = Column(Text, nullable=False)
    due_date = Column(DateTime(timezone=True))
    status = Column(String(50), default="todo", nullable=False) # todo, completed
    linked_goal_id = Column(UUID(as_uuid=True), ForeignKey("goals.id", ondelete="SET NULL"), nullable=True)

    user = relationship("User", back_populates="action_items")
    conversation = relationship("Conversation", back_populates="action_items")
    linked_goal = relationship("Goal", back_populates="action_items")
