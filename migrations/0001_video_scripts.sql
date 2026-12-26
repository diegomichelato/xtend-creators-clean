CREATE TABLE IF NOT EXISTS video_scripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id integer NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  campaign_id integer REFERENCES campaigns(id) ON DELETE SET NULL,
  hook_text text NOT NULL,
  body_text text NOT NULL,
  cta_text text NOT NULL,
  on_screen_text jsonb NOT NULL DEFAULT '[]'::jsonb,
  broll_notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  model_used varchar(120) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS video_scripts_creator_created_idx
  ON video_scripts (creator_id, created_at DESC);
