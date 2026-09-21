// Edge Function: admin-change-password
// Permite a un usuario con rol "admin" cambiar la contraseña de otro usuario.
// El service_role key vive solo aquí (variable de entorno del lado del servidor),
// nunca en el HTML público. Ver index.html (abrirCambiarPassword).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SERVICE_ROLE_KEY = Deno.env.get("SERVICE_ROLE_KEY")!;

  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace("Bearer ", "");
  if (!jwt) return json({ error: "No autenticado" }, 401);

  // Cliente "como el usuario que llama", para verificar quién es y su rol.
  const callerClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userErr } = await callerClient.auth.getUser(jwt);
  if (userErr || !userData?.user) return json({ error: "Sesión inválida" }, 401);

  const { data: perfil, error: perfilErr } = await callerClient
    .from("perfiles")
    .select("rol")
    .eq("id", userData.user.id)
    .single();

  if (perfilErr || perfil?.rol !== "admin") {
    return json({ error: "Solo un administrador puede cambiar contraseñas de otros usuarios" }, 403);
  }

  let body: { userId?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body inválido" }, 400);
  }

  const { userId, newPassword } = body;
  if (!userId || !newPassword || newPassword.length < 6) {
    return json({ error: "Falta userId o la contraseña tiene menos de 6 caracteres" }, 400);
  }

  // Cliente admin, solo aquí, con el service_role key.
  const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { error: updateErr } = await adminClient.auth.admin.updateUserById(userId, {
    password: newPassword,
  });

  if (updateErr) return json({ error: updateErr.message }, 400);

  return json({ ok: true });
});
