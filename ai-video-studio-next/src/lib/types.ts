export type StudioKey = "dashboard" | "story" | "characters" | "environments" | "storyboard" | "prompts" | "images" | "videos" | "audio" | "editor" | "library" | "settings";
export type AspectRatio = "16:9" | "9:16" | "1:1";
export type LockKey = "identity" | "face" | "costume" | "voice";

export interface Character {
  id: string;
  name: string;
  kind: string;
  appearance: string;
  costume: string;
  voice: string;
  expression: string;
  locks: Record<LockKey, boolean>;
  reference?: string;
}
export interface Environment {
  id: string;
  name: string;
  category: string;
  description: string;
  locked: boolean;
  reference?: string;
}
export interface Scene {
  id: string;
  number: number;
  title: string;
  duration: number;
  location: string;
  characters: string[];
  action: string;
  expression: string;
  bodyMotion: string;
  cameraMove: string;
  cameraAngle: string;
  lighting: string;
  dialogue: string;
  sound: string;
  music: string;
  continuity: string;
  prompt?: string;
}
export interface MediaAsset {
  id: string;
  name: string;
  kind: "image" | "video" | "audio";
  src: string;
  addedAt: string;
}
export interface Project {
  id: string;
  title: string;
  genre: string;
  duration: string;
  ratio: AspectRatio;
  style: string;
  synopsis: string;
  script: string;
  characters: Character[];
  environments: Environment[];
  scenes: Scene[];
  assets: MediaAsset[];
  promptEdits?: Record<string, string>;
  subtitle: string;
  volume: number;
  transition: string;
  updatedAt: string;
}

export const NAV_GROUPS: { label: string; items: { key: StudioKey; label: string; icon: string }[] }[] = [
  { label: "WORKSPACE", items: [
    { key: "dashboard", label: "Dashboard", icon: "layout" },
    { key: "story", label: "Story Studio", icon: "book" },
    { key: "characters", label: "Character Studio", icon: "users" },
    { key: "environments", label: "Environment Studio", icon: "mountain" },
    { key: "storyboard", label: "Storyboard Studio", icon: "clapperboard" },
    { key: "prompts", label: "Prompt Generator", icon: "wand" },
  ] },
  { label: "PRODUCTION", items: [
    { key: "images", label: "Image Generator", icon: "image" },
    { key: "videos", label: "Video Generator", icon: "film" },
    { key: "audio", label: "Audio Studio", icon: "audio" },
    { key: "editor", label: "Film Editor", icon: "timeline" },
  ] },
  { label: "LIBRARY", items: [
    { key: "library", label: "Project Library", icon: "folder" },
    { key: "settings", label: "Settings", icon: "settings" },
  ] },
];

const now = new Date().toISOString();
export function createStarterProject(): Project {
  const envId = "env-home";
  const charId = "char-nara";
  return {
    id: crypto.randomUUID(),
    title: "Cahaya di Atas Arunika",
    genre: "Fantasi",
    duration: "30 detik",
    ratio: "16:9",
    style: "Animasi 3D sinematik, detail halus, pencahayaan volumetrik",
    synopsis: "Di desa yang kehilangan cahaya, Nara mengikuti lentera tua menuju puncak bukit dan menemukan bahwa harapan kecil mampu menyalakan kembali seluruh Arunika.",
    script: "Malam menyelimuti Arunika. Lentera di tangan Nara berdenyut pelan.\n\nNARA: Kalau cahayanya masih ada, berarti kita belum terlambat.\n\nIa melangkah menaiki bukit. Jauh di bawah, satu demi satu jendela mulai menyala.",
    characters: [{ id: charId, name: "Nara", kind: "Tokoh utama", appearance: "Remaja pemberani, mata cokelat hangat, rambut hitam sebahu", costume: "Jaket perjalanan biru tua dengan syal amber", voice: "Suara muda, tenang, optimistis", expression: "Tekad yang lembut", locks: { identity: true, face: true, costume: true, voice: true } }],
    environments: [{ id: envId, name: "Desa Arunika", category: "Pedesaan", description: "Desa bukit kecil dengan rumah kayu beratap gelap, kabut tipis, lentera hangat dan langit malam biru tua.", locked: true }],
    scenes: [
      { id: "scene-1", number: 1, title: "Lentera yang Bertahan", duration: 8, location: "Desa Arunika", characters: [charId], action: "Nara mengangkat lentera yang berpendar lembut", expression: "Penuh tekad", bodyMotion: "Mengangkat lentera perlahan, mantel bergerak diterpa angin", cameraMove: "Dolly in", cameraAngle: "Medium shot", lighting: "Cahaya amber dari lentera, ambient biru malam", dialogue: "Kalau cahayanya masih ada, berarti kita belum terlambat.", sound: "Angin malam lembut", music: "Piano minimal hangat", continuity: "Nara berdiri di depan rumah kayu; lentera berada di tangan kanannya." },
      { id: "scene-2", number: 2, title: "Mendaki Bukit", duration: 10, location: "Desa Arunika", characters: [charId], action: "Nara mulai menapaki jalur menuju bukit", expression: "Fokus dan berharap", bodyMotion: "Berjalan menanjak, langkah mantap, lentera mengayun pelan", cameraMove: "Tracking shot", cameraAngle: "Low angle", lighting: "Lentera menerangi jalan berkabut, siluet desa di kejauhan", dialogue: "", sound: "Langkah di tanah basah, angin", music: "String pad meningkat perlahan", continuity: "Berlanjut dari halaman rumah menuju jalur bukit yang terlihat; lentera tetap di tangan kanan." },
      { id: "scene-3", number: 3, title: "Arunika Menyala", duration: 12, location: "Desa Arunika", characters: [charId], action: "Dari puncak bukit, Nara menyaksikan jendela desa menyala satu per satu", expression: "Takjub dan lega", bodyMotion: "Nara berhenti, menoleh ke arah desa dan tersenyum", cameraMove: "Dolly out", cameraAngle: "Wide shot", lighting: "Kontras cahaya lentera amber dengan titik cahaya di desa", dialogue: "", sound: "Lonceng kecil dari kejauhan", music: "Orkestra lembut berkembang", continuity: "Jalur bukit berujung di puncak; rumah-rumah Arunika tetap terlihat di bawah." },
    ],
    assets: [], subtitle: "", volume: 80, transition: "Cross dissolve", updatedAt: now,
  };
}

export function cloneProject(project: Project): Project {
  return { ...structuredClone(project), id: crypto.randomUUID(), title: `${project.title} (salinan)`, updatedAt: new Date().toISOString() };
}
