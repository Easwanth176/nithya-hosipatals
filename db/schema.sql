-- Safe to run repeatedly: every statement is idempotent.

create extension if not exists pg_trgm;

create table if not exists users (
  id serial primary key,
  username text not null unique,
  full_name text not null,
  role text not null check (role in ('admin', 'receptionist')),
  password_hash text not null,
  must_change_password boolean not null default true,
  active boolean not null default true,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id int not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip text not null default '',
  user_agent text not null default ''
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists rate_limits (
  key text primary key,
  count int not null,
  window_start timestamptz not null
);

create table if not exists settings (
  key text primary key,
  value text not null
);

create table if not exists departments (
  id serial primary key,
  name text not null unique,
  active boolean not null default true
);

create table if not exists doctors (
  id serial primary key,
  name text not null,
  qualification text not null default '',
  department_id int references departments(id),
  consultation_fee numeric(12, 2) not null default 0 check (consultation_fee >= 0),
  visits_allowed int not null default 1 check (visits_allowed >= 1),
  validity_days int not null default 0 check (validity_days >= 0),
  active boolean not null default true
);

create table if not exists services (
  id serial primary key,
  name text not null unique,
  category text not null default 'General',
  rate numeric(12, 2) not null default 0 check (rate >= 0),
  active boolean not null default true
);

create table if not exists beds (
  id serial primary key,
  ward text not null,
  bed_no text not null,
  daily_rate numeric(12, 2) not null default 0 check (daily_rate >= 0),
  active boolean not null default true,
  unique (ward, bed_no)
);

create sequence if not exists patient_no_seq start 1;
create sequence if not exists ip_no_seq start 1;
create sequence if not exists receipt_no_seq start 1;

create table if not exists patients (
  id serial primary key,
  patient_no bigint not null unique default nextval('patient_no_seq'),
  title text not null default '',
  first_name text not null,
  surname text not null default '',
  gender text not null check (gender in ('Female', 'Male', 'Other')),
  dob date,
  age_years int check (age_years between 0 and 130),
  relation_type text not null default '',
  relation_name text not null default '',
  mobile text not null default '',
  phone text not null default '',
  address text not null default '',
  village text not null default '',
  town text not null default '',
  district text not null default '',
  blood_group text not null default '',
  notes text not null default '',
  created_by int references users(id),
  created_at timestamptz not null default now(),
  updated_by int references users(id),
  updated_at timestamptz not null default now()
);
create index if not exists patients_mobile_idx on patients (mobile);
create index if not exists patients_name_trgm_idx on patients using gin ((first_name || ' ' || surname) gin_trgm_ops);

create table if not exists counters (
  name text not null,
  period text not null,
  n int not null,
  primary key (name, period)
);

create table if not exists op_visits (
  id serial primary key,
  visit_day date not null,
  reg_seq int not null,
  patient_id int not null references patients(id),
  visited_at timestamptz not null default now(),
  department_id int references departments(id),
  doctor_id int not null references doctors(id),
  referral_doctor text not null default '',
  consult_doctor text not null default '',
  kind text not null check (kind in ('new', 'review')),
  review_of int references op_visits(id),
  visits_allowed int,
  valid_till date,
  temp text not null default '',
  weight_kg numeric(6, 2),
  height_cm numeric(6, 2),
  bp text not null default '',
  complaint text not null default '',
  narration text not null default '',
  status text not null default 'active' check (status in ('active', 'cancelled')),
  cancel_reason text not null default '',
  created_by int references users(id),
  created_at timestamptz not null default now(),
  updated_by int references users(id),
  updated_at timestamptz not null default now(),
  unique (visit_day, reg_seq)
);
create index if not exists op_visits_patient_idx on op_visits (patient_id);
create index if not exists op_visits_day_idx on op_visits (visit_day);

create table if not exists admissions (
  id serial primary key,
  ip_no bigint not null unique default nextval('ip_no_seq'),
  patient_id int not null references patients(id),
  admitted_at timestamptz not null default now(),
  department_id int references departments(id),
  doctor_id int not null references doctors(id),
  bed_id int not null references beds(id),
  bed_rate numeric(12, 2) not null default 0,
  reason text not null default '',
  attendant_name text not null default '',
  attendant_relation text not null default '',
  attendant_mobile text not null default '',
  status text not null default 'admitted' check (status in ('admitted', 'discharged', 'cancelled')),
  discount numeric(12, 2) not null default 0 check (discount >= 0),
  discharged_at timestamptz,
  diagnosis text not null default '',
  procedures text not null default '',
  treatment text not null default '',
  condition_on_discharge text not null default '',
  medications text not null default '',
  advice text not null default '',
  follow_up_on date,
  cancel_reason text not null default '',
  created_by int references users(id),
  created_at timestamptz not null default now(),
  updated_by int references users(id),
  updated_at timestamptz not null default now()
);
create index if not exists admissions_patient_idx on admissions (patient_id);
create unique index if not exists admissions_bed_occupied_idx on admissions (bed_id) where status = 'admitted';

create table if not exists bill_items (
  id serial primary key,
  op_visit_id int references op_visits(id),
  admission_id int references admissions(id),
  service_id int references services(id),
  description text not null,
  qty numeric(10, 2) not null default 1 check (qty > 0),
  rate numeric(12, 2) not null check (rate >= 0),
  charged_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check ((op_visit_id is null) <> (admission_id is null))
);
create index if not exists bill_items_visit_idx on bill_items (op_visit_id);
create index if not exists bill_items_admission_idx on bill_items (admission_id);

create table if not exists payments (
  id serial primary key,
  receipt_no bigint not null unique default nextval('receipt_no_seq'),
  patient_id int not null references patients(id),
  op_visit_id int references op_visits(id),
  admission_id int references admissions(id),
  kind text not null check (kind in ('op', 'advance', 'final', 'refund')),
  amount numeric(12, 2) not null check (amount > 0),
  mode text not null check (mode in ('Cash', 'UPI', 'Card', 'Cheque', 'Bank transfer')),
  reference text not null default '',
  received_at timestamptz not null default now(),
  created_by int references users(id),
  cancelled_at timestamptz,
  cancelled_by int references users(id),
  cancel_reason text not null default ''
);
create index if not exists payments_received_idx on payments (received_at);
create index if not exists payments_patient_idx on payments (patient_id);

create table if not exists consultation_requests (
  id serial primary key,
  created_at timestamptz not null default now(),
  concern text not null default '',
  mode text not null default '',
  preferred_day date,
  slot text not null default '',
  doctor_pref text not null default '',
  name text not null,
  phone text not null,
  note text not null default '',
  lang text not null default 'en',
  status text not null default 'new' check (status in ('new', 'contacted', 'booked', 'closed')),
  staff_note text not null default '',
  patient_id int references patients(id),
  handled_by int references users(id),
  handled_at timestamptz
);
create index if not exists consultation_requests_status_idx on consultation_requests (status, created_at desc);

create table if not exists site_images (
  id serial primary key,
  slot text not null check (slot in ('hero', 'doctor', 'gallery')),
  url text not null,
  pathname text not null,
  width int not null,
  height int not null,
  caption_en text not null default '',
  caption_te text not null default '',
  sort_order int not null default 0,
  published boolean not null default true,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id int references users(id),
  action text not null,
  entity text not null,
  entity_id text not null default '',
  detail text not null default ''
);
create index if not exists audit_log_at_idx on audit_log (at desc);

insert into departments (name)
select 'GYNAECOLOGY' where not exists (select 1 from departments);

insert into doctors (name, qualification, department_id, consultation_fee, visits_allowed, validity_days)
select 'Dr G. Kiranmai', 'MBBS, OBG, Diploma in Laparoscopy', (select id from departments order by id limit 1), 350, 3, 7
where not exists (select 1 from doctors);
