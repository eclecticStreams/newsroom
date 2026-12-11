/* Cloud connection. The publishable key is designed to be public — security comes from the database rules in supabase/schema.sql.
   Never put the secret / service_role key here. Leave url empty to run in local-only mode (v1.0 behaviour). */
const CLOUD = window.PP_CLOUD_TEST || {
  url: 'https://cxiwdmafwlojlebagsbx.supabase.co',
  key: 'sb_publishable_CTuwZ22iDgyTqAOdHpMM9w_CDBL4BhL'
};
