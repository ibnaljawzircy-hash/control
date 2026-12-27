-- ============================================================================
-- منصة كنترول الاختبارات — مخطط قاعدة بيانات Supabase (PostgreSQL + RLS + Realtime)
-- نفّذ هذا الملف مرة واحدة من: Supabase Dashboard → SQL Editor → New query → Run
-- ثم فعّل: Authentication → Providers → Anonymous Sign-Ins (تفعيل الدخول المجهول)
-- ============================================================================

-- 1. جدول المساحة والإعدادات والجدول (Workspaces)
create table if not exists public.workspaces (
  workspace_id text primary key check (workspace_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null,
  session jsonb not null default '{}'::jsonb,
  paper_classes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. جدول أعضاء المساحة للأجهزة المتصلة (Workspace Members — RLS Gate)
create table if not exists public.workspace_members (
  workspace_id text not null references public.workspaces(workspace_id) on delete cascade,
  user_id uuid not null,
  role text not null default 'operator' check (role in ('operator', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- 3. جدول اللجان وقوائم الطلاب (Committees)
create table if not exists public.committees (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  workspace_id text not null references public.workspaces(workspace_id) on delete cascade,
  owner_id uuid not null,
  number integer not null check (number between 1 and 999),
  name text not null check (char_length(name) between 1 and 100),
  room text not null default '' check (char_length(room) <= 100),
  floor text not null default '' check (char_length(floor) <= 80),
  proctor_name text not null default 'مشرف اللجنة' check (char_length(proctor_name) <= 120),
  subject text not null default 'الاختبار العام' check (char_length(subject) <= 120),
  stage_id text not null default 'stage-elementary' check (stage_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  student_count integer not null default 0 check (student_count between 0 and 200),
  students jsonb not null default '[]'::jsonb,
  attendance_submitted_at text check (attendance_submitted_at is null or char_length(attendance_submitted_at) <= 64),
  papers_received_at text check (papers_received_at is null or char_length(papers_received_at) <= 64),
  papers_returned_at text check (papers_returned_at is null or char_length(papers_returned_at) <= 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_committees_workspace_number
  on public.committees (workspace_id, number);

-- 4. جدول الطلبات والتنبيهات الفورية (Requests)
create table if not exists public.requests (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  workspace_id text not null references public.workspaces(workspace_id) on delete cascade,
  owner_id uuid not null,
  committee_id text not null references public.committees(id) on delete cascade,
  type text not null check (type in ('absence', 'supplies', 'emergency_exit', 'urgent_attendance')),
  status text not null check (status in ('pending', 'in_progress', 'resolved')),
  student_name text check (student_name is null or char_length(student_name) <= 120),
  seat_number text check (seat_number is null or char_length(seat_number) <= 32),
  guardian_phone text check (guardian_phone is null or char_length(guardian_phone) <= 32),
  items jsonb,
  notes text check (notes is null or char_length(notes) <= 500),
  exam_day_id text check (exam_day_id is null or char_length(exam_day_id) <= 64),
  created_at_iso text not null check (char_length(created_at_iso) between 1 and 64),
  acknowledged_at text check (acknowledged_at is null or char_length(acknowledged_at) <= 64),
  resolved_at text check (resolved_at is null or char_length(resolved_at) <= 64),
  handled_by text check (handled_by is null or char_length(handled_by) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_requests_workspace_created
  on public.requests (workspace_id, created_at desc);

create index if not exists idx_requests_committee
  on public.requests (committee_id);

-- 5. جدول المعلمين والمراقبين (Teachers)
create table if not exists public.teachers (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  workspace_id text not null references public.workspaces(workspace_id) on delete cascade,
  owner_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  specialty text check (specialty is null or char_length(specialty) <= 100),
  phone text check (phone is null or char_length(phone) <= 32),
  teaching_classes text check (teaching_classes is null or char_length(teaching_classes) <= 300),
  assigned_committee_id text check (assigned_committee_id is null or char_length(assigned_committee_id) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_teachers_workspace
  on public.teachers (workspace_id);

-- 6. جدول متابعة سير أوراق الاختبارات (Paper Tracking)
create table if not exists public.paper_tracking (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  workspace_id text not null references public.workspaces(workspace_id) on delete cascade,
  owner_id uuid not null,
  key text not null check (char_length(key) between 1 and 200),
  day_id text not null check (char_length(day_id) between 1 and 64),
  period_number integer not null check (period_number in (1, 2)),
  stage_id text not null check (char_length(stage_id) between 1 and 64),
  class_id text not null check (char_length(class_id) between 1 and 64),
  teacher_name text check (teacher_name is null or char_length(teacher_name) <= 120),
  questions_copied_at text check (questions_copied_at is null or char_length(questions_copied_at) <= 64),
  received_from_proctors_at text check (received_from_proctors_at is null or char_length(received_from_proctors_at) <= 64),
  essay_graded_at text check (essay_graded_at is null or char_length(essay_graded_at) <= 64),
  auto_graded_at text check (auto_graded_at is null or char_length(auto_graded_at) <= 64),
  recorded_at text check (recorded_at is null or char_length(recorded_at) <= 64),
  audited_at text check (audited_at is null or char_length(audited_at) <= 64),
  printed_at text check (printed_at is null or char_length(printed_at) <= 64),
  matched_at text check (matched_at is null or char_length(matched_at) <= 64),
  answer_sheets_received_at text check (answer_sheets_received_at is null or char_length(answer_sheets_received_at) <= 64),
  archived_at text check (archived_at is null or char_length(archived_at) <= 64),
  notes text check (notes is null or char_length(notes) <= 500),
  updated_at_iso text check (updated_at_iso is null or char_length(updated_at_iso) <= 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, key)
);

create index if not exists idx_paper_tracking_workspace
  on public.paper_tracking (workspace_id);

-- 7. جدول أرشيف الأيام للجان (Per-Day Committee Archives)
create table if not exists public.day_archives (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  workspace_id text not null references public.workspaces(workspace_id) on delete cascade,
  owner_id uuid not null,
  day_id text not null check (day_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  day_name text check (day_name is null or char_length(day_name) <= 64),
  date_text text check (date_text is null or char_length(date_text) <= 64),
  committee_id text not null references public.committees(id) on delete cascade,
  committee_number integer not null check (committee_number between 1 and 999),
  committee_name text not null check (char_length(committee_name) between 1 and 100),
  room text check (room is null or char_length(room) <= 100),
  floor text check (floor is null or char_length(floor) <= 80),
  stage_id text not null check (stage_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  proctor_name text check (proctor_name is null or char_length(proctor_name) <= 120),
  subject text check (subject is null or char_length(subject) <= 120),
  student_count integer not null default 0 check (student_count between 0 and 200),
  students jsonb not null default '[]'::jsonb,
  attendance_submitted_at text check (attendance_submitted_at is null or char_length(attendance_submitted_at) <= 64),
  papers_received_at text check (papers_received_at is null or char_length(papers_received_at) <= 64),
  papers_returned_at text check (papers_returned_at is null or char_length(papers_returned_at) <= 64),
  completed_at text check (completed_at is null or char_length(completed_at) <= 64),
  saved_at_iso text not null check (char_length(saved_at_iso) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_day_archives_workspace_day
  on public.day_archives (workspace_id, day_id);

-- 8. جدول خطوط الهوية المشتركة عبر الأجهزة (Shared Brand Fonts)
create table if not exists public.brand_fonts (
  workspace_id text not null references public.workspaces(workspace_id) on delete cascade,
  slot text not null check (slot in ('regular', 'bold')),
  owner_id uuid not null,
  file_name text not null check (char_length(file_name) between 1 and 200),
  size integer not null check (size between 1 and 15728640),
  revision text not null check (char_length(revision) between 1 and 64),
  uploaded_at text not null check (char_length(uploaded_at) between 1 and 64),
  data_base64 text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, slot)
);

-- ==================== التحديث التلقائي لحقل updated_at ====================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'workspaces',
    'workspace_members',
    'committees',
    'requests',
    'teachers',
    'paper_tracking',
    'day_archives',
    'brand_fonts'
  ] loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I;', tbl, tbl);
    execute format(
      'create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at();',
      tbl, tbl
    );
  end loop;
end $$;

-- ==================== دالة التحقق من صلاحية الوصول للمساحة ====================
create or replace function public.has_workspace_access(target_workspace_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspaces w
    where w.workspace_id = target_workspace_id
      and w.owner_id = auth.uid()
  )
  or exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace_id
      and m.user_id = auth.uid()
  );
$$;

-- ==================== سياسات الأمان Row Level Security (RLS) ====================
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.committees enable row level security;
alter table public.requests enable row level security;
alter table public.teachers enable row level security;
alter table public.paper_tracking enable row level security;
alter table public.day_archives enable row level security;
alter table public.brand_fonts enable row level security;

-- Workspaces policies
drop policy if exists "workspaces_select" on public.workspaces;
create policy "workspaces_select" on public.workspaces
  for select to authenticated
  using (public.has_workspace_access(workspace_id));

drop policy if exists "workspaces_insert" on public.workspaces;
create policy "workspaces_insert" on public.workspaces
  for insert to authenticated
  with check (workspace_id = 'school-main' and owner_id = auth.uid());

drop policy if exists "workspaces_update" on public.workspaces;
create policy "workspaces_update" on public.workspaces
  for update to authenticated
  using (public.has_workspace_access(workspace_id))
  with check (public.has_workspace_access(workspace_id));

-- Workspace Members policies
drop policy if exists "workspace_members_select" on public.workspace_members;
create policy "workspace_members_select" on public.workspace_members
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "workspace_members_insert" on public.workspace_members;
create policy "workspace_members_insert" on public.workspace_members
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id = 'school-main'
    and role = 'operator'
    and public.has_workspace_access(workspace_id)
  );

-- Shared workspace child tables policies (committees, requests, teachers, paper_tracking, day_archives, brand_fonts)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'committees',
    'requests',
    'teachers',
    'paper_tracking',
    'day_archives',
    'brand_fonts'
  ] loop
    execute format('drop policy if exists "%I_select" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%I_select" on public.%I for select to authenticated using (public.has_workspace_access(workspace_id));',
      tbl, tbl
    );

    execute format('drop policy if exists "%I_insert" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%I_insert" on public.%I for insert to authenticated with check (owner_id = auth.uid() and public.has_workspace_access(workspace_id));',
      tbl, tbl
    );

    execute format('drop policy if exists "%I_update" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%I_update" on public.%I for update to authenticated using (public.has_workspace_access(workspace_id)) with check (public.has_workspace_access(workspace_id));',
      tbl, tbl
    );

    execute format('drop policy if exists "%I_delete" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%I_delete" on public.%I for delete to authenticated using (public.has_workspace_access(workspace_id));',
      tbl, tbl
    );
  end loop;
end $$;

-- ==================== تفعيل المزامنة اللحظية (Supabase Realtime) ====================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'workspaces',
    'committees',
    'requests',
    'teachers',
    'paper_tracking',
    'day_archives',
    'brand_fonts'
  ] loop
    execute format('alter table public.%I replica identity full;', tbl);
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I;', tbl);
    end if;
  end loop;
end $$;
