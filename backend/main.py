"""AI VIDEO STUDIO Backend - FastAPI, in-memory, local adapters optional."""
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone
from enum import Enum
import uuid, shutil

app = FastAPI(title="AI VIDEO STUDIO API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

class JobStatus(str, Enum):
    PENDING="Pending"; PROCESSING="Processing"; COMPLETED="Completed"; FAILED="Failed"

class ProjectCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    genre: str="Fantasi"; style: str="Animasi 3D (Pixar/Disney Style)"; aspect_ratio: str="9:16"; idea: Optional[str]=""
class StoryGenerateRequest(BaseModel):
    project_id: str; idea: str; genre: str="Fantasi"; default_duration: int=8
class CharacterCreate(BaseModel):
    project_id: str; name: str; role: str="Karakter Utama"; face_shape: Optional[str]=""; body_shape: Optional[str]=""; skin: Optional[str]=""; hair: Optional[str]=""; eyes: Optional[str]=""; clothing: Optional[str]=""; accessories: Optional[str]=""; height: Optional[str]=""; voice_profile: Optional[str]=""; expression: Optional[str]=""; character_lock: bool=True; costume_lock: bool=True; face_lock: bool=True; voice_lock: bool=True
class EnvironmentCreate(BaseModel):
    project_id: str; name: str; category: str="Eksterior"; description: str; lighting: Optional[str]="Cahaya alami sinematik"; atmosphere: Optional[str]="Jelas dan mendalam"; environment_lock: bool=True
class SceneCreate(BaseModel):
    project_id: str; number: int; duration: int=8; environment_id: Optional[str]=None; character_ids: List[str]=[]; activity: str; expression: Optional[str]=""; body_motion: Optional[str]=""; camera_angle: str="Wide shot"; camera_movement: str="Orbit"; lighting: Optional[str]=""; dialogue: Optional[str]=""; sfx: Optional[str]=""; music: Optional[str]=""
class PromptCompileRequest(BaseModel):
    project_id: str; scene_id: str

DB_PROJECTS: Dict[str,Any]={}; DB_CHARACTERS: Dict[str,list]={}; DB_ENVIRONMENTS: Dict[str,list]={}; DB_SCENES: Dict[str,list]={}; DB_JOBS: Dict[str,Any]={}
def now(): return datetime.now(timezone.utc).isoformat()
def nid(p): return f"{p}-{uuid.uuid4().hex[:8].upper()}"
def need_project(pid):
    if pid not in DB_PROJECTS: raise HTTPException(404,"Project tidak ditemukan")
    return DB_PROJECTS[pid]
def create_job(t,pid,payload=None):
    j={"id":nid("JOB"),"type":t,"project_id":pid,"status":JobStatus.PENDING,"result":None,"error":None,"created_at":now(),"updated_at":now(),"payload":payload or {}}
    DB_JOBS[j["id"]]=j; return j

@app.get("/")
def root(): return {"app":"AI VIDEO STUDIO API","status":"ok","ffmpeg":bool(shutil.which("ffmpeg")),"projects":len(DB_PROJECTS)}
@app.get("/health")
def health(): return root()
@app.post("/api/projects")
def create_project(data:ProjectCreate):
    p=data.model_dump(); p.update(id=nid("PRJ"),created_at=now()); DB_PROJECTS[p["id"]]=p
    DB_CHARACTERS[p["id"]]=[]; DB_ENVIRONMENTS[p["id"]]=[]; DB_SCENES[p["id"]]=[]; return p
@app.get("/api/projects")
def list_projects(): return list(DB_PROJECTS.values())
@app.get("/api/projects/{project_id}")
def get_project(project_id:str):
    p=need_project(project_id); return {**p,"characters":DB_CHARACTERS[project_id],"environments":DB_ENVIRONMENTS[project_id],"scenes":DB_SCENES[project_id]}
@app.post("/api/characters")
def create_character(data:CharacterCreate):
    need_project(data.project_id); c=data.model_dump(); c["id"]=nid("CHR"); DB_CHARACTERS[data.project_id].append(c); return c
@app.post("/api/environments")
def create_environment(data:EnvironmentCreate):
    need_project(data.project_id); e=data.model_dump(); e["id"]=nid("ENV"); DB_ENVIRONMENTS[data.project_id].append(e); return e
@app.post("/api/scenes")
def create_scene(data:SceneCreate):
    need_project(data.project_id); s=data.model_dump(); s["id"]=nid("SCN"); DB_SCENES[data.project_id].append(s); DB_SCENES[data.project_id].sort(key=lambda x:x["number"]); return s
@app.post("/api/story/generate")
def generate_story(data:StoryGenerateRequest):
    p=need_project(data.project_id); job=create_job("story",data.project_id,data.model_dump())
    scenes=[]
    beats=["Pembuka hook cepat","Masalah muncul","Karakter bereaksi","Usaha pertama gagal","Ide baru","Aksi cepat","Komplikasi lucu","Kerja sama","Puncak aksi","Masalah hampir selesai","Twist kecil","Penyelesaian","Reaksi bahagia","Petunjuk episode berikut","Penutup"]
    for i,b in enumerate(beats,1):
        s={"id":nid("SCN"),"project_id":data.project_id,"number":i,"duration":data.default_duration,"activity":f"{b}: {data.idea}","camera_angle":"Wide shot fokus adegan","camera_movement":"Gerakan cepat, orbit depan ke samping","dialogue":"","sfx":"","music":""}
        DB_SCENES[data.project_id].append(s); scenes.append(s)
    job.update(status=JobStatus.COMPLETED,result={"scenes":len(scenes)},updated_at=now())
    return {"job":job,"project":p,"scenes":scenes}
@app.post("/api/prompt/compile")
def compile_prompt(data:PromptCompileRequest):
    p=need_project(data.project_id)
    scene=next((s for s in DB_SCENES[data.project_id] if s["id"]==data.scene_id),None)
    if not scene: raise HTTPException(404,"Scene tidak ditemukan")
    chars=", ".join(c["name"]+" "+(c.get("clothing") or "") for c in DB_CHARACTERS[data.project_id])
    prompt=f"{p['style']}, {p['aspect_ratio']}, karakter tetap sama: {chars}. Adegan: {scene['activity']}. Kamera {scene['camera_angle']}, {scene['camera_movement']}, fokus adegan bukan kamera, gerakan cepat padat, durasi {scene['duration']} detik. Dialog Indonesia persis: \"{scene.get('dialogue','')}\""
    return {"scene_id":scene["id"],"prompt":prompt}
@app.get("/api/jobs")
def list_jobs(): return list(DB_JOBS.values())
@app.post("/api/render")
def render(project_id:str):
    need_project(project_id); job=create_job("render",project_id)
    if not shutil.which("ffmpeg"):
        job.update(status=JobStatus.FAILED,error="FFmpeg tidak ditemukan",updated_at=now())
    else:
        job.update(status=JobStatus.PENDING,result="Render menunggu klip video di timeline frontend/backend",updated_at=now())
    return job
