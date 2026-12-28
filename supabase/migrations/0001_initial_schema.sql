-- ============================================================================
-- Council AI — Initial PostgreSQL / Supabase Migration
-- Covers all 18 domain tables, relationships, indexes, triggers & RLS policies
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
-- Enable pgvector if available in your Supabase project for semantic chunk search:
-- CREATE EXTENSION IF NOT EXISTS vector;

-- ----------------------------------------------------------------------------
-- 1. profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. projects
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#8B5CF6',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_projects_user_id ON public.projects(user_id);

-- ----------------------------------------------------------------------------
-- 3. conversations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON public.conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_project_id ON public.conversations(project_id);

-- ----------------------------------------------------------------------------
-- 4. agents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  avatar TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#8B5CF6',
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  system_instructions TEXT NOT NULL,
  temperature NUMERIC(3,2) NOT NULL DEFAULT 0.60,
  max_tokens INTEGER NOT NULL DEFAULT 1500,
  enabled_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agents_user_id ON public.agents(user_id);

-- ----------------------------------------------------------------------------
-- 5. debates
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.debates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  task_prompt TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'balanced',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'paused', 'stopped', 'completed', 'failed')),
  current_phase TEXT NOT NULL DEFAULT 'understanding'
    CHECK (current_phase IN (
      'understanding', 'independent_analysis', 'discussion',
      'cross_examination', 'improvement', 'evaluation', 'final_answer'
    )),
  max_rounds INTEGER NOT NULL DEFAULT 3,
  current_round INTEGER NOT NULL DEFAULT 0,
  web_search_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  max_budget_usd NUMERIC(10,4) NOT NULL DEFAULT 2.0000,
  max_duration_seconds INTEGER NOT NULL DEFAULT 600,
  is_demo_mode BOOLEAN NOT NULL DEFAULT FALSE,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0.000000,
  extra_instructions TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_debates_user_id ON public.debates(user_id);
CREATE INDEX IF NOT EXISTS idx_debates_status ON public.debates(status);
CREATE INDEX IF NOT EXISTS idx_debates_created_at ON public.debates(created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. debate_agents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.debate_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debate_id UUID NOT NULL REFERENCES public.debates(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES public.agents(id) ON DELETE SET NULL,
  agent_snapshot JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  tokens_used INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0.000000,
  assigned_task TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_debate_agents_debate_id ON public.debate_agents(debate_id);

-- ----------------------------------------------------------------------------
-- 7. debate_rounds
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.debate_rounds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debate_id UUID NOT NULL REFERENCES public.debates(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  phase TEXT NOT NULL,
  summary TEXT,
  convergence_score NUMERIC(4,3),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_debate_rounds_debate_id ON public.debate_rounds(debate_id);

-- ----------------------------------------------------------------------------
-- 8. messages
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debate_id UUID NOT NULL REFERENCES public.debates(id) ON DELETE CASCADE,
  round_id UUID REFERENCES public.debate_rounds(id) ON DELETE SET NULL,
  agent_key TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  phase TEXT NOT NULL,
  round_number INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  reasoning_summary TEXT,
  reply_to_message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  reply_to_agent_key TEXT,
  stance TEXT CHECK (stance IN ('agree', 'disagree', 'info', 'improve', 'verify', 'neutral')),
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0.000000,
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_debate_id ON public.messages(debate_id);
CREATE INDEX IF NOT EXISTS idx_messages_phase ON public.messages(phase);

-- ----------------------------------------------------------------------------
-- 9. agent_evaluations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debate_id UUID NOT NULL REFERENCES public.debates(id) ON DELETE CASCADE,
  target_agent_key TEXT NOT NULL,
  evaluator_agent_key TEXT NOT NULL DEFAULT 'judge',
  accuracy_score NUMERIC(5,2) NOT NULL,
  relevance_score NUMERIC(5,2) NOT NULL,
  completeness_score NUMERIC(5,2) NOT NULL,
  feasibility_score NUMERIC(5,2) NOT NULL,
  evidence_quality_score NUMERIC(5,2) NOT NULL,
  creativity_score NUMERIC(5,2) NOT NULL,
  weighted_total NUMERIC(5,2) NOT NULL,
  strengths JSONB NOT NULL DEFAULT '[]'::jsonb,
  weaknesses JSONB NOT NULL DEFAULT '[]'::jsonb,
  verdict TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agent_evaluations_debate_id ON public.agent_evaluations(debate_id);

-- ----------------------------------------------------------------------------
-- 10. final_answers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.final_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debate_id UUID NOT NULL UNIQUE REFERENCES public.debates(id) ON DELETE CASCADE,
  executive_summary TEXT NOT NULL,
  best_solution TEXT NOT NULL,
  detailed_explanation TEXT NOT NULL,
  implementation_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  supporting_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  risks_and_limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
  alternative_solutions JSONB NOT NULL DEFAULT '[]'::jsonb,
  unresolved_disagreements JSONB NOT NULL DEFAULT '[]'::jsonb,
  accepted_suggestions JSONB NOT NULL DEFAULT '[]'::jsonb,
  rejected_suggestions JSONB NOT NULL DEFAULT '[]'::jsonb,
  final_recommendation TEXT NOT NULL,
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 11. answer_versions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.answer_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  final_answer_id UUID NOT NULL REFERENCES public.final_answers(id) ON DELETE CASCADE,
  debate_id UUID NOT NULL REFERENCES public.debates(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  reviewer_provider TEXT,
  reviewer_model TEXT,
  change_summary TEXT,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_answer_versions_final_answer_id ON public.answer_versions(final_answer_id);

-- ----------------------------------------------------------------------------
-- 12. api_connections (API keys stored AES-256-GCM encrypted at rest)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  encrypted_api_key TEXT,
  key_last4 TEXT,
  base_url TEXT,
  selected_model TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_test_status TEXT CHECK (last_test_status IN ('untested', 'ok', 'error')),
  last_test_message TEXT,
  last_tested_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_api_connections_user_id ON public.api_connections(user_id);

-- ----------------------------------------------------------------------------
-- 13. uploaded_files
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.uploaded_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  debate_id UUID REFERENCES public.debates(id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_path TEXT,
  extracted_char_count INTEGER NOT NULL DEFAULT 0,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_user_id ON public.uploaded_files(user_id);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_debate_id ON public.uploaded_files(debate_id);

-- ----------------------------------------------------------------------------
-- 14. document_chunks
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id UUID NOT NULL REFERENCES public.uploaded_files(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  page_number INTEGER,
  content TEXT NOT NULL,
  token_estimate INTEGER NOT NULL DEFAULT 0,
  embedding JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_document_chunks_file_id ON public.document_chunks(file_id);

-- ----------------------------------------------------------------------------
-- 15. citations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.citations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debate_id UUID NOT NULL REFERENCES public.debates(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  url TEXT,
  snippet TEXT,
  source_type TEXT NOT NULL DEFAULT 'web' CHECK (source_type IN ('web', 'document', 'calculation', 'model')),
  verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('verified', 'partially_verified', 'unverified', 'disputed')),
  page_number INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_citations_debate_id ON public.citations(debate_id);

-- ----------------------------------------------------------------------------
-- 16. usage_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  debate_id UUID REFERENCES public.debates(id) ON DELETE SET NULL,
  agent_key TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0.000000,
  latency_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'error', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_usage_logs_user_id ON public.usage_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_usage_logs_created_at ON public.usage_logs(created_at DESC);

-- ----------------------------------------------------------------------------
-- 17. user_preferences
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light', 'system')),
  default_mode TEXT NOT NULL DEFAULT 'balanced',
  default_max_budget_usd NUMERIC(10,4) NOT NULL DEFAULT 2.0000,
  monthly_budget_usd NUMERIC(10,2) NOT NULL DEFAULT 50.00,
  default_provider TEXT,
  default_model TEXT,
  custom_pricing JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 18. shared_reports
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shared_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  debate_id UUID NOT NULL REFERENCES public.debates(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  share_token TEXT NOT NULL UNIQUE,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_shared_reports_token ON public.shared_reports(share_token);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debate_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debate_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.final_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.answer_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uploaded_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.citations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_reports ENABLE ROW LEVEL SECURITY;

-- Direct user_id ownership policies
CREATE POLICY "Users manage own profile" ON public.profiles
  FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "Users manage own projects" ON public.projects
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own conversations" ON public.conversations
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users view default or own agents" ON public.agents
  FOR SELECT USING (is_default = TRUE OR auth.uid() = user_id);
CREATE POLICY "Users manage own agents" ON public.agents
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own debates" ON public.debates
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own debate_agents" ON public.debate_agents
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debates d WHERE d.id = debate_id AND d.user_id = auth.uid()));

CREATE POLICY "Users manage own debate_rounds" ON public.debate_rounds
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debates d WHERE d.id = debate_id AND d.user_id = auth.uid()));

CREATE POLICY "Users manage own messages" ON public.messages
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debates d WHERE d.id = debate_id AND d.user_id = auth.uid()));

CREATE POLICY "Users manage own evaluations" ON public.agent_evaluations
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debates d WHERE d.id = debate_id AND d.user_id = auth.uid()));

CREATE POLICY "Users manage own final_answers" ON public.final_answers
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debates d WHERE d.id = debate_id AND d.user_id = auth.uid()));

CREATE POLICY "Users manage own answer_versions" ON public.answer_versions
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debates d WHERE d.id = debate_id AND d.user_id = auth.uid()));

CREATE POLICY "Users manage own api_connections" ON public.api_connections
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own uploaded_files" ON public.uploaded_files
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own document_chunks" ON public.document_chunks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own citations" ON public.citations
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debates d WHERE d.id = debate_id AND d.user_id = auth.uid()));

CREATE POLICY "Users manage own usage_logs" ON public.usage_logs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own preferences" ON public.user_preferences
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own shared_reports" ON public.shared_reports
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
