from fastapi import APIRouter
from fastapi.responses import FileResponse, RedirectResponse

from ...core.config import STATIC

router = APIRouter()


@router.get("/")
def index():
    return FileResponse(STATIC / "index.html")


@router.get("/new")
def new():
    return FileResponse(STATIC / "new.html")


@router.get("/g/{slug}")
def split_page(slug: str):
    return FileResponse(STATIC / "split.html")


@router.get("/sw.js")  # from the root, so it may look after /g/ pages
def service_worker():
    return FileResponse(STATIC / "sw.js")


@router.get("/login")
def login_page():
    return FileResponse(STATIC / "login.html")


@router.get("/profile")
def profile_page():
    return FileResponse(STATIC / "profile.html")


@router.get("/dashboard")
def dashboard_page():
    return RedirectResponse("/")  # Home is the dashboard now; old links and emails still land


@router.get("/friends")
def friends_page():
    return FileResponse(STATIC / "friends.html")


@router.get("/activity")
def activity_page():
    return FileResponse(STATIC / "activity.html")
