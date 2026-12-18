import type { Project, Scene } from "./types";

export interface CompiledPrompt { image: string; video: string; camera: string; motion: string; negative: string; audio: string; }
const value = (input: string, fallback: string) => input.trim() || fallback;
export function compilePrompt(project: Project, scene: Scene): CompiledPrompt {
  const cast = project.characters.filter((c) => scene.characters.includes(c.id));
  const characterText = cast.length ? cast.map((c) => `${c.name}, ${c.appearance}; wearing ${c.costume}${c.locks.identity || c.locks.face ? " (preserve exact character identity and facial features)" : ""}${c.locks.costume ? " (costume locked)" : ""}`).join("; ") : "No defined character reference; preserve the described scene identity";
  const place = project.environments.find((e) => e.name === scene.location);
  const environment = place ? `${place.name}: ${place.description}${place.locked ? " (environment locked; keep layout and visual details consistent)" : ""}` : value(scene.location, "A cinematic story location");
  const continuity = value(scene.continuity, "Continue the established visual continuity from the previous scene");
  const common = `${project.style}. ${characterText}. ${environment}. ${value(scene.action, "A quiet story moment")}. Expression: ${value(scene.expression, "Natural, subtle expression")}. Lighting: ${value(scene.lighting, "Soft cinematic lighting")}. Atmosphere: emotionally resonant, cohesive cinematic color grading. ${continuity}. Aspect ratio ${project.ratio}.`;
  return {
    image: `Cinematic storyboard keyframe, ${common} Still frame composition, high visual clarity, strong silhouette, refined production design.`,
    video: `Create a ${scene.duration}-second cinematic shot. ${common} Natural pacing, coherent movement, stable subject appearance, no abrupt location change.`,
    camera: `${value(scene.cameraAngle, "Medium shot")}; ${value(scene.cameraMove, "Subtle dolly in")}. Intentional composition, controlled focus, cinematic lens perspective.`,
    motion: `${value(scene.bodyMotion, "Subtle natural movement")}. Keep movement physically plausible and consistent with the established pose and props.`,
    negative: "identity drift, face changes, costume changes, extra limbs, malformed hands, flicker, jitter, abrupt cuts, unmotivated location change, duplicated characters, text, watermark, low-detail artifacts",
    audio: `Dialogue: ${scene.dialogue.trim() || "No spoken dialogue"}. Sound effects: ${value(scene.sound, "None specified")}. Music: ${value(scene.music, "None specified")}. Preserve clear dialogue and a restrained cinematic mix.`,
  };
}
