export interface ControlProject { id: string; name: string; cwd: string; endpoint: string; workspace: string }
export interface Session { id: string; project_id: string; native_id: string | null; source_key: string | null; title: string; paused: number }
export interface ControlMessage {
  id: string; device_id: string; identity: string; session_id: string; request_hash: string; text: string;
  state: string; position: number; revision: number; native_turn: string | null; result: string; reason: string;
  expires_at: number;
}
