# Hike sync setup

GoPro clip -> Google Drive folder "Urbris Hikes" -> Urbris, checked every 10 minutes.
Do this once, on a computer.

## 1. Supabase: SQL editor, paste, Run

```sql
create table hikes (
  id text primary key,
  name text,
  started_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz default now(),
  meta jsonb,
  data jsonb
);
alter table hikes enable row level security;
```

`SUPABASE_KEY` must be the service-role key, the same as for the members table.
Stills go in the existing public `route-images` bucket under unguessable names.

## 2. Google: script.google.com, New project

1. Replace what's there with all of `drive_watch.gs`.
2. Beside **Services** press **+**, choose **Google Drive API**, press **Add**.
3. Save, pick **setup** in the function list, press **Run**, and allow access. Google warns
   that the app is unverified because you wrote it: Advanced, then Go to project.
4. The log shows your key and a link to your hikes.

## 3. Render: urbris service

- Environment: add `HIKE_SYNC_KEY` with the key from the log.
- Settings, Build Command: `pip install -r requirements.txt` (needed only for still frames).

## GoPro

1080p, 30 fps, GPS on. Wait for the GPS icon to go solid before recording.

## If a clip doesn't appear

Apps Script, **Executions** shows the reason. A clip is tried 6 times; run `retryFailed` to
start over. Clips closer than 3 hours apart join the same hike.
