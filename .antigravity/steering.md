# Steering & Architecture Map: Memos

This file serves as the project's north star, system architecture map, database schema definition, and implementation state tracker. It provides a shared memory layer for future development sessions.

---

## 1. Core Project Vision & UVP

### The Vision
**Memos** is a compounding personal career intelligence journal designed for managing and extracting compounding value from informational interviews. Instead of letting career advice, industry insights, and networking conversations fade into forgotten notes, Memos captures, transcribes, analyzes, and synthesizes them against the user's specific career trajectory.

### The One Unique Value Proposition (UVP)
> Memos explicitly knows your career goals, remembers the historical context of every conversation, and connects them all into a compounding, multi-conversation synthesis of where your career is going, what skills you lack, and what you should focus on next.

---

## 2. System Architecture & Data Flow

Memos uses a React Native (Expo) frontend paired with a FastAPI Python backend, utilizing Celery + Redis for asynchronous processing pipelines, Supabase for data and audio storage, and LLM APIs (OpenAI Whisper & Claude) for processing.

### System Architecture Diagram
```mermaid
graph TD
    %% Frontend
    subgraph Client [Expo iOS App]
        RN[React Native UI]
        AudioRec[Audio Recording Utility]
        State[Local App State]
    end

    %% API Gateway & Backend
    subgraph Backend [FastAPI Backend]
        API[FastAPI Router]
        AuthMiddleware[Supabase Auth Guard]
    end

    %% Async Tasks
    subgraph AsyncJobs [Celery & Redis Worker]
        TaskQueue[Redis Message Broker]
        Worker[Celery Task Workers]
    end

    %% External Services
    subgraph AI [External AI Services]
        Whisper[OpenAI Whisper API]
        Claude[Claude API]
    end

    %% Database & Storage
    subgraph DataStore [Supabase Cloud]
        DB[(PostgreSQL + pgvector)]
        Bucket[Audio Storage Bucket]
    end

    %% Data Flow Connections
    RN -->|1. Authenticate & Fetch Goals| API
    AudioRec -->|2. Upload Raw Audio| Bucket
    RN -->|3. Trigger Process Job| API
    API -->|4. Push Job to Queue| TaskQueue
    TaskQueue -->|5. Consume Job| Worker
    Worker -->|6. Retrieve Audio URL| Bucket
    Worker -->|7. Send Audio to Whisper| Whisper
    Whisper -->|8. Return Transcript text| Worker
    Worker -->|9. Write Raw Transcript| DB
    Worker -->|10. Query Transcripts & User Goals| DB
    Worker -->|11. Send context to Claude| Claude
    Claude -->|12. Return structured insights & patterns| Worker
    Worker -->|13. Write Insights & Patterns| DB
    RN -->|14. Realtime subscription / Poll status| DB
```

### End-to-End Data Flow
1. **Audio Capture & Upload**: The user records an informational interview using the React Native app. Once complete, the audio file is uploaded directly (or proxied) to a Supabase Storage bucket.
2. **Analysis Initiation**: The mobile client sends a request to the FastAPI backend with the audio file reference and the target goals context.
3. **Queueing**: FastAPI creates a pending `Conversation` record in Supabase DB and queues a Celery task via Redis.
4. **Transcription**: The Celery worker downloads/reads the audio file from Supabase Storage and sends it to the OpenAI Whisper API to get the text transcript.
5. **Insights Extraction**: The Celery worker sends the transcript, along with the user's current Career Goals, to the Claude API. Claude extracts:
   - Key insights, advice, and tips.
   - Actionable next steps.
   - Mentioned companies/roles.
6. **Cross-Conversation Pattern Matching**: The worker queries historical transcripts and insights. It invokes Claude to perform cross-conversation synthesis, looking for:
   - Trends in advice (e.g., "3 different mentors suggested learning Go").
   - Contradictions (e.g., "Company X's recruiter says Y, but engineering lead says Z").
   - Gaps (unaddressed target skills).
7. **Storage**: All output is saved back to Supabase (PostgreSQL with `pgvector` for semantic search and pattern grouping).

---

## 3. Database Schema Design (Supabase PostgreSQL)

```sql
-- Enable pgvector extension for semantic similarity search
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. USERS PROFILE (Linked to Supabase Auth)
CREATE TABLE public.profiles (
    id UUID REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    full_name TEXT,
    avatar_url TEXT
);

-- 2. CAREER GOALS
CREATE TABLE public.goals (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    title TEXT NOT NULL,          -- e.g., "Staff Engineer at a fintech"
    target_roles TEXT[],          -- e.g., ["Staff Software Engineer", "Tech Lead"]
    target_companies TEXT[],      -- e.g., ["Stripe", "Plaid", "Adyen"]
    skills_to_build TEXT[],       -- e.g., ["Go", "Distributed Systems", "System Design"]
    is_active BOOLEAN DEFAULT true NOT NULL
);

-- 3. CONVERSATIONS
CREATE TABLE public.conversations (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    title TEXT NOT NULL,          -- e.g., "Chat with Jane (Staff @ Stripe)"
    interviewer_name TEXT,        -- User's name
    interviewee_name TEXT NOT NULL,
    interviewee_role TEXT,        -- e.g., "Staff Engineer"
    interviewee_company TEXT,     -- e.g., "Stripe"
    date TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    audio_file_path TEXT,         -- Supabase storage path
    status TEXT DEFAULT 'pending' NOT NULL -- 'pending', 'transcribing', 'analyzing', 'completed', 'failed'
);

-- 4. TRANSCRIPTS
CREATE TABLE public.transcripts (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE UNIQUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    raw_text TEXT NOT NULL,
    segments JSONB                 -- Timestamped segments for UI playback syncing
);

-- 5. INSIGHTS (Atomic advice, companies, roles mentioned per conversation)
CREATE TABLE public.insights (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    category TEXT NOT NULL,        -- 'career_advice', 'company_culture', 'tech_stack', 'interview_tip', 'other'
    content TEXT NOT NULL,
    embedding VECTOR(1536)         -- Vector embedding of the insight content for similarity comparisons
);

-- 6. CROSS-CONVERSATION PATTERNS (Compounding Intelligence)
CREATE TABLE public.patterns (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    title TEXT NOT NULL,          -- e.g., "Recurring Advice on Stripe Systems Engineering"
    description TEXT NOT NULL,
    pattern_type TEXT NOT NULL,    -- 'consensus', 'contradiction', 'skill_gap', 'trend'
    source_conversations UUID[] NOT NULL, -- Array of conversation_ids that formed this pattern
    is_archived BOOLEAN DEFAULT false NOT NULL
);

-- 7. ACTION ITEMS
CREATE TABLE public.action_items (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    task TEXT NOT NULL,
    due_date TIMESTAMP WITH TIME ZONE,
    status TEXT DEFAULT 'todo' NOT NULL, -- 'todo', 'completed'
    linked_goal_id UUID REFERENCES public.goals(id) ON DELETE SET NULL
);
```

---

## 4. Current Implementation Progress

### Frontend (Expo/iOS)
- [ ] Initialize Expo project with TypeScript and Expo Router.
- [ ] Implement design system (dark/minimal UI with `#BFFF00` accents).
- [ ] Implement audio recording & playback utility.
- [ ] Implement Supabase client auth (email/password or magic links).
- [ ] Build Goals tracking dashboard.
- [ ] Build Conversation lists & details screen.
- [ ] Build Audio player with scroll-synced transcript viewing.
- [ ] Build Insights & Cross-conversation dashboard.

### Backend (FastAPI + Celery + Redis)
- [ ] Initialize FastAPI project structure with dependency injection.
- [ ] Implement Supabase Auth verification middleware.
- [ ] Implement audio upload endpoints.
- [ ] Set up Celery worker configuration and Redis broker connections.
- [ ] Build OpenAI Whisper transcription Celery task.
- [ ] Build Claude API insights extraction Celery task.
- [ ] Build Claude-based pattern synthesizer across all past transcripts.
- [ ] Build API endpoints for retrieval of goals, conversations, transcripts, insights, and patterns.

### Infrastructure & Database
- [ ] Initialize Supabase project (Database and Storage).
- [ ] Apply DB schemas and enable `pgvector`.
- [ ] Implement row-level security (RLS) policies on all tables.
- [ ] Deploy backend (FastAPI) and Celery/Redis cluster environments.

---

## 5. Next Immediate Steps

1. **Workspace Setting**: Advise user to set `/Users/mythrisathish/.gemini/antigravity/scratch/memos` as the active workspace.
2. **Generate Skills Blueprint**: Write `.antigravity/skills.md` containing specific implementation rules for our tech stack.
3. **Database Spin-up**: Write SQL migration scripts and verify connection credentials.
4. **Backend Kick-off**: Setup the FastAPI backend structure, models, and dependencies.
