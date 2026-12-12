-- ============================================================================
-- AI Code Reviewer — Self-Hosted SQL Server Production Schema (001_initial_schema.sql)
-- Organization: TechPlatform (Single-Organization Enterprise Architecture)
-- Modeled for self-hosted Docker / SQL Server deployments alongside Firebase cloud mode.
-- ============================================================================

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'organizations')
CREATE TABLE organizations (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  name NVARCHAR(120) NOT NULL,
  slug NVARCHAR(120) NOT NULL UNIQUE,
  plan_tier NVARCHAR(40) NOT NULL DEFAULT 'Pro Plan',
  default_language NVARCHAR(80) NOT NULL DEFAULT 'JavaScript / TypeScript',
  quality_score_threshold INT NOT NULL DEFAULT 80,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'users')
CREATE TABLE users (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  organization_id UNIQUEIDENTIFIER NOT NULL REFERENCES organizations(id),
  email NVARCHAR(255) NOT NULL UNIQUE,
  display_name NVARCHAR(120) NOT NULL,
  initials NVARCHAR(6) NOT NULL,
  password_hash NVARCHAR(255) NULL,
  github_username NVARCHAR(100) NULL,
  is_active BIT NOT NULL DEFAULT 1,
  last_login_at DATETIME2 NULL,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'roles')
CREATE TABLE roles (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  name NVARCHAR(40) NOT NULL UNIQUE, -- Admin, Lead Reviewer, Developer, Viewer
  description NVARCHAR(255) NULL
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'permissions')
CREATE TABLE permissions (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  code NVARCHAR(80) NOT NULL UNIQUE,
  description NVARCHAR(255) NULL
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'role_permissions')
CREATE TABLE role_permissions (
  role_id UNIQUEIDENTIFIER NOT NULL REFERENCES roles(id),
  permission_id UNIQUEIDENTIFIER NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'user_roles')
CREATE TABLE user_roles (
  user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
  role_id UNIQUEIDENTIFIER NOT NULL REFERENCES roles(id),
  assigned_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  PRIMARY KEY (user_id, role_id)
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'sessions')
CREATE TABLE sessions (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
  token_hash NVARCHAR(128) NOT NULL UNIQUE,
  ip_address NVARCHAR(64) NULL,
  user_agent NVARCHAR(255) NULL,
  expires_at DATETIME2 NOT NULL,
  revoked_at DATETIME2 NULL,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'integrations')
CREATE TABLE integrations (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  organization_id UNIQUEIDENTIFIER NOT NULL REFERENCES organizations(id),
  provider NVARCHAR(40) NOT NULL, -- github, gitlab, bitbucket, jenkins, jira, slack
  status NVARCHAR(30) NOT NULL DEFAULT 'not_connected',
  encrypted_config NVARCHAR(MAX) NULL,
  last_health_check_at DATETIME2 NULL,
  updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_integrations_org_provider UNIQUE (organization_id, provider)
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'github_installations')
CREATE TABLE github_installations (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  organization_id UNIQUEIDENTIFIER NOT NULL REFERENCES organizations(id),
  installation_id BIGINT NOT NULL UNIQUE,
  account_login NVARCHAR(120) NOT NULL,
  app_id NVARCHAR(64) NOT NULL,
  encrypted_webhook_secret NVARCHAR(MAX) NULL,
  status NVARCHAR(30) NOT NULL DEFAULT 'active',
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'repositories')
CREATE TABLE repositories (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  organization_id UNIQUEIDENTIFIER NOT NULL REFERENCES organizations(id),
  github_repo_id BIGINT NULL,
  name NVARCHAR(120) NOT NULL,
  full_name NVARCHAR(200) NOT NULL,
  provider NVARCHAR(30) NOT NULL DEFAULT 'github',
  language NVARCHAR(60) NOT NULL DEFAULT 'Node.js',
  default_branch NVARCHAR(80) NOT NULL DEFAULT 'main',
  auto_review_enabled BIT NOT NULL DEFAULT 1,
  quality_threshold INT NOT NULL DEFAULT 80,
  status NVARCHAR(30) NOT NULL DEFAULT 'connected',
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_repositories_org_fullname UNIQUE (organization_id, full_name)
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'pull_requests')
CREATE TABLE pull_requests (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  repository_id UNIQUEIDENTIFIER NOT NULL REFERENCES repositories(id),
  pr_number INT NOT NULL,
  title NVARCHAR(300) NOT NULL,
  description NVARCHAR(MAX) NULL,
  author_name NVARCHAR(120) NOT NULL,
  author_email NVARCHAR(255) NULL,
  source_branch NVARCHAR(160) NOT NULL,
  target_branch NVARCHAR(160) NOT NULL DEFAULT 'main',
  head_sha NVARCHAR(64) NOT NULL,
  status NVARCHAR(40) NOT NULL DEFAULT 'pending', -- approved, changes_requested, reviewing, pending, failed
  latest_quality_score INT NULL,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_pull_requests_repo_number UNIQUE (repository_id, pr_number)
);
CREATE INDEX IX_pull_requests_repo_status ON pull_requests(repository_id, status);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'pr_commits')
CREATE TABLE pr_commits (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  pull_request_id UNIQUEIDENTIFIER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  sha NVARCHAR(64) NOT NULL,
  message NVARCHAR(500) NOT NULL,
  author_name NVARCHAR(120) NOT NULL,
  committed_at DATETIME2 NOT NULL
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'pr_files')
CREATE TABLE pr_files (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  pull_request_id UNIQUEIDENTIFIER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  file_path NVARCHAR(400) NOT NULL,
  status NVARCHAR(20) NOT NULL DEFAULT 'modified',
  additions INT NOT NULL DEFAULT 0,
  deletions INT NOT NULL DEFAULT 0,
  diff_patch NVARCHAR(MAX) NULL
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ai_provider_keys')
CREATE TABLE ai_provider_keys (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  organization_id UNIQUEIDENTIFIER NOT NULL REFERENCES organizations(id),
  provider NVARCHAR(40) NOT NULL DEFAULT 'gemini',
  key_name NVARCHAR(120) NOT NULL,
  masked_key NVARCHAR(64) NOT NULL,
  encrypted_key NVARCHAR(MAX) NOT NULL,
  priority INT NOT NULL DEFAULT 1,
  is_enabled BIT NOT NULL DEFAULT 1,
  health_status NVARCHAR(30) NOT NULL DEFAULT 'healthy',
  cooldown_until DATETIME2 NULL,
  usage_count BIGINT NOT NULL DEFAULT 0,
  last_error NVARCHAR(500) NULL,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ai_key_usage_logs')
CREATE TABLE ai_key_usage_logs (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  ai_provider_key_id UNIQUEIDENTIFIER NOT NULL REFERENCES ai_provider_keys(id),
  review_run_id UNIQUEIDENTIFIER NULL,
  model_name NVARCHAR(80) NOT NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  latency_ms INT NOT NULL DEFAULT 0,
  http_status INT NOT NULL DEFAULT 200,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'review_runs')
CREATE TABLE review_runs (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  pull_request_id UNIQUEIDENTIFIER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  head_sha NVARCHAR(64) NOT NULL,
  status NVARCHAR(30) NOT NULL DEFAULT 'queued', -- queued, running, completed, failed
  model_used NVARCHAR(80) NOT NULL,
  score_algorithm_version NVARCHAR(20) NOT NULL DEFAULT 'v1.2.0',
  quality_score INT NULL,
  summary NVARCHAR(MAX) NULL,
  duration_ms INT NOT NULL DEFAULT 0,
  prompt_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  error_message NVARCHAR(1000) NULL,
  started_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  completed_at DATETIME2 NULL
);
CREATE INDEX IX_review_runs_pr_started ON review_runs(pull_request_id, started_at DESC);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'review_findings')
CREATE TABLE review_findings (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  review_run_id UNIQUEIDENTIFIER NOT NULL REFERENCES review_runs(id) ON DELETE CASCADE,
  pull_request_id UNIQUEIDENTIFIER NOT NULL REFERENCES pull_requests(id),
  repository_id UNIQUEIDENTIFIER NOT NULL REFERENCES repositories(id),
  severity NVARCHAR(20) NOT NULL, -- critical, high, medium, low, informational
  category NVARCHAR(40) NOT NULL,
  title NVARCHAR(255) NOT NULL,
  description NVARCHAR(MAX) NOT NULL,
  why_it_matters NVARCHAR(MAX) NULL,
  file_path NVARCHAR(400) NOT NULL,
  line_number INT NOT NULL,
  source NVARCHAR(30) NOT NULL DEFAULT 'gemini',
  confidence DECIMAL(4,3) NOT NULL DEFAULT 0.900,
  status NVARCHAR(30) NOT NULL DEFAULT 'open', -- open, resolved, dismissed, false_positive
  suggested_fix_before NVARCHAR(MAX) NULL,
  suggested_fix_after NVARCHAR(MAX) NULL,
  is_actionable BIT NOT NULL DEFAULT 1,
  detected_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_review_findings_severity_status ON review_findings(severity, status);
CREATE INDEX IX_review_findings_repo_cat ON review_findings(repository_id, category);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'review_comments')
CREATE TABLE review_comments (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  review_finding_id UNIQUEIDENTIFIER NOT NULL REFERENCES review_findings(id) ON DELETE CASCADE,
  author_user_id UNIQUEIDENTIFIER NULL REFERENCES users(id),
  github_comment_id BIGINT NULL,
  body NVARCHAR(MAX) NOT NULL,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'static_analysis_results')
CREATE TABLE static_analysis_results (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  review_run_id UNIQUEIDENTIFIER NOT NULL REFERENCES review_runs(id) ON DELETE CASCADE,
  check_name NVARCHAR(160) NOT NULL,
  tool_name NVARCHAR(80) NOT NULL,
  status NVARCHAR(20) NOT NULL, -- passed, warning, failed
  issues_count INT NOT NULL DEFAULT 0,
  duration_ms INT NOT NULL DEFAULT 0,
  summary NVARCHAR(500) NULL
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'quality_scores')
CREATE TABLE quality_scores (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  review_run_id UNIQUEIDENTIFIER NOT NULL REFERENCES review_runs(id) ON DELETE CASCADE,
  total_score INT NOT NULL,
  correctness_score INT NOT NULL,
  security_score INT NOT NULL,
  performance_score INT NOT NULL,
  maintainability_score INT NOT NULL,
  testing_score INT NOT NULL,
  architecture_score INT NOT NULL,
  algorithm_version NVARCHAR(20) NOT NULL DEFAULT 'v1.2.0',
  calculated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'review_rules')
CREATE TABLE review_rules (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  organization_id UNIQUEIDENTIFIER NOT NULL REFERENCES organizations(id),
  repository_id UNIQUEIDENTIFIER NULL REFERENCES repositories(id),
  rule_code NVARCHAR(80) NOT NULL,
  name NVARCHAR(160) NOT NULL,
  category NVARCHAR(40) NOT NULL,
  severity NVARCHAR(20) NOT NULL,
  is_enabled BIT NOT NULL DEFAULT 1,
  updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'organization_settings')
CREATE TABLE organization_settings (
  organization_id UNIQUEIDENTIFIER PRIMARY KEY REFERENCES organizations(id),
  auto_review_new_prs BIT NOT NULL DEFAULT 1,
  comment_inline BIT NOT NULL DEFAULT 1,
  include_suggestions BIT NOT NULL DEFAULT 1,
  fail_on_high_severity BIT NOT NULL DEFAULT 0,
  ai_model NVARCHAR(80) NOT NULL DEFAULT 'gemini-4-hydrogen',
  thinking_level NVARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
  max_retries INT NOT NULL DEFAULT 2,
  timeout_ms INT NOT NULL DEFAULT 30000,
  updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'webhook_deliveries')
CREATE TABLE webhook_deliveries (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  provider NVARCHAR(30) NOT NULL DEFAULT 'github',
  delivery_id NVARCHAR(128) NOT NULL UNIQUE,
  event_name NVARCHAR(80) NOT NULL,
  action_name NVARCHAR(80) NULL,
  repository_name NVARCHAR(200) NULL,
  pr_number INT NULL,
  signature_verified BIT NOT NULL DEFAULT 0,
  status NVARCHAR(30) NOT NULL, -- processed, duplicate_ignored, rejected_signature
  received_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_webhook_deliveries_received ON webhook_deliveries(received_at DESC);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'notifications')
CREATE TABLE notifications (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
  title NVARCHAR(200) NOT NULL,
  body NVARCHAR(500) NOT NULL,
  link_path NVARCHAR(255) NULL,
  is_read BIT NOT NULL DEFAULT 0,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'audit_logs')
CREATE TABLE audit_logs (
  id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
  organization_id UNIQUEIDENTIFIER NOT NULL REFERENCES organizations(id),
  actor_user_id UNIQUEIDENTIFIER NULL REFERENCES users(id),
  actor_name NVARCHAR(120) NOT NULL,
  actor_role NVARCHAR(40) NOT NULL,
  action NVARCHAR(120) NOT NULL,
  target NVARCHAR(200) NOT NULL,
  details NVARCHAR(MAX) NULL,
  created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_audit_logs_org_created ON audit_logs(organization_id, created_at DESC);
