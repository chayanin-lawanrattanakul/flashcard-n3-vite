import { createClient, type Session } from "@supabase/supabase-js";

export type Progress = {
  // key: "vocab:jp-to-meaning" | "grammar:..." | "choice" -> ids ที่ทำแล้ว
  guessed: Record<string, number[]>;
  // สถิติ quiz ช้อยส์ต่อคำศัพท์ id
  quiz: Record<string, { c: number; w: number }>;
  // ช่วงลำดับที่เลือกฝึก (ตำแหน่งเริ่ม-จบ เริ่มนับที่ 1) แยกตามหมวด
  range?: Record<string, [number, number]>;
  // true = ไล่ตามลำดับ, false/undefined = สุ่ม
  sequential?: boolean;
  updatedAt: number;
};

const LOCAL_KEY = "n3-progress";
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export const supabase = url && key ? createClient(url, key) : null;

export function emptyProgress(): Progress {
  return { guessed: {}, quiz: {}, updatedAt: 0 };
}

export function loadLocal(): Progress {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return { ...emptyProgress(), ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return emptyProgress();
}

export function saveLocal(p: Progress) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(p));
}

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function onAuthChange(cb: (s: Session | null) => void) {
  supabase?.auth.onAuthStateChange((_e, s) => cb(s));
}

export async function sendMagicLink(email: string) {
  if (!supabase) throw new Error("ยังไม่ได้ตั้งค่า Supabase");
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL },
  });
  if (error) throw error;
}

export async function signOut() {
  await supabase?.auth.signOut();
}

export async function pullRemote(userId: string): Promise<Progress | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("user_progress")
    .select("data")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data ? ({ ...emptyProgress(), ...data.data } as Progress) : null;
}

export async function pushRemote(userId: string, p: Progress) {
  if (!supabase) return;
  const { error } = await supabase.from("user_progress").upsert({
    user_id: userId,
    data: p,
    updated_at: new Date(p.updatedAt).toISOString(),
  });
  if (error) throw error;
}
