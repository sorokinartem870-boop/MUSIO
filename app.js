/* MUSIO — static frontend + Supabase Auth/DB */
const SUPABASE_URL = "https://nfnmcmgfvwvdflnjbsko.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_EouOd-5wBba7PB67z7Pv0Q_BXU8tISs";
const SITE_URL = "https://sorokinartem870-boop.github.io/MUSIO/";
const db = window.supabase?.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const audio = $("#audio");
let user = null, tracks = [], favorites = new Set(), playlists = [], queue = [], currentIndex = -1, authMode = "login", repeat = false, shuffle = false;
const demoTracks = [];
const AUDIUS_API = "https://api.audius.co/v1";
const AUDIUS_APP = "MUSIO";
const externalLikes = new Set(JSON.parse(localStorage.getItem("musio-audius-likes") || "[]"));
async function fetchAudius(query = "") {
  const endpoint = query ? "/tracks/search" : "/tracks/trending";
  const bases = ["https://api.audius.co/v1", "https://discoveryprovider.audius.co/v1"];
  let payload = null, lastError = null;
  for (const base of bases) {
    try {
      const url = new URL(base + endpoint);
      url.searchParams.set("app_name", AUDIUS_APP);
      url.searchParams.set("limit", "30");
      if (query) url.searchParams.set("query", query);
      const response = await fetch(url.toString());
      if (!response.ok) throw new Error("Audius API: " + response.status);
      payload = await response.json();
      if (Array.isArray(payload.data)) break;
    } catch (error) { lastError = error; }
  }
  if (!payload || !Array.isArray(payload.data)) throw (lastError || new Error("Audius catalog unavailable"));
  return payload.data.map(t => ({
    id: "audius:" + t.id,
    title: t.title || "Без названия",
    artist: t.user?.name || "Audius artist",
    album: t.album_title || "",
    duration_seconds: t.duration || 0,
    cover_url: t.artwork?.["480x480"] || t.artwork?.["150x150"] || "",
    audio_url: "https://api.audius.co/v1/tracks/" + encodeURIComponent(t.id) + "/stream?app_name=" + encodeURIComponent(AUDIUS_APP),
    source: "Audius",
    source_url: "https://audius.co/" + encodeURIComponent(t.user?.handle || "") + "/" + encodeURIComponent(t.title || "")
  }));
}

function toast(msg){const el=$("#toast");el.textContent=msg;el.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove("show"),2600)}
function time(s){if(!Number.isFinite(s))return "0:00";return Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0")}
function safeText(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function art(t){return t.cover_url?'<img class="track-cover" src="'+safeText(t.cover_url)+'" alt="" loading="lazy">':'<div class="track-cover">♫</div>'}
function renderTracks(list,target){const el=$(target);if(!list.length){el.innerHTML='<div class="empty-state"><b>Пока здесь тихо</b>Добавь треки в каталог или войди в аккаунт.</div>';return}
el.innerHTML=list.map((t,i)=>'<div class="track-row"><button class="row-play" data-play="'+safeText(t.id)+'">▶</button>'+art(t)+'<div class="track-meta"><b>'+safeText(t.title)+'</b><small>'+safeText(t.artist)+(t.album?' · '+safeText(t.album):"")+'</small></div><span class="track-duration">'+time(t.duration_seconds)+'</span><button class="track-action '+(favorites.has(t.id)?"liked":"")+'" data-like="'+safeText(t.id)+'" title="В избранное">'+(favorites.has(t.id)?"♥":"♡")+'</button></div>').join("")}
function navigate(view){$$(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+view));$$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));if(view==="library")renderLibrary();if(view==="favorites")renderFavorites();if(view==="search")renderTracks(filtered($("#main-search").value),"#search-results");window.scrollTo({top:0,behavior:"smooth"})}
function filtered(q=""){q=q.trim().toLowerCase();return tracks.filter(t=>!q||[t.title,t.artist,t.album,t.genre].some(x=>(x||"").toLowerCase().includes(q)))}
function renderHome(){renderTracks(tracks.slice(0,8),"#home-tracks");$("#track-count").textContent=tracks.length+" треков"}
function renderFavorites(){renderTracks(tracks.filter(t=>favorites.has(t.id)),"#favorite-tracks")}
function renderLibrary(){const el=$("#library-content");if(!user){el.innerHTML='<div class="empty-state"><b>Твоя коллекция ждёт тебя</b>Войди, чтобы хранить избранное и создавать плейлисты.<br><br><button class="primary-btn" id="library-login">Войти →</button></div>';return}el.innerHTML=playlists.length?playlists.map(p=>'<div class="playlist-card"><div class="playlist-cover">♫</div><div><b>'+safeText(p.title)+'</b><small>'+(p.description?safeText(p.description)+" · ":"")+'Твой плейлист</small></div></div>').join(""):'<div class="empty-state"><b>Пока нет плейлистов</b>Создай первую подборку под своё настроение.</div>'}
function renderPlaylistNav(){$("#playlist-nav").innerHTML=user?(playlists.length?playlists.map(p=>'<button class="playlist-link" data-playlist="'+safeText(p.id)+'">♫ &nbsp;'+safeText(p.title)+'</button>').join(""):'<p class="muted small">Плейлисты пока не созданы</p>'):'<p class="muted small">Войди, чтобы создавать плейлисты</p>'}
async function loadData(){
  if(!db){toast("Supabase не загрузился");return}
  const {data:sessionData}=await db.auth.getSession();
  user=sessionData.session?.user||null;
  $("#auth-button").innerHTML=user?"Аккаунт ↗":"Войти <span>↗</span>";
  const {data:ts,error}=await db.from("tracks").select("*").order("created_at",{ascending:false}).limit(100);
  if(error)console.warn(error);
  let openCatalog=[];
  try{openCatalog=await fetchAudius()}catch(err){console.warn("Audius catalog unavailable",err)}
  tracks=[...(ts||[]),...openCatalog];
  if(user){
    const [{data:f},{data:p}]=await Promise.all([
      db.from("favorites").select("track_id").eq("user_id",user.id),
      db.from("playlists").select("*").eq("user_id",user.id).order("created_at",{ascending:false})
    ]);
    favorites=new Set([...(f||[]).map(x=>x.track_id),...externalLikes]);
    playlists=p||[];
  }else{favorites=new Set(externalLikes);playlists=[]}
  renderHome();renderTracks(tracks,"#search-results");renderPlaylistNav();renderLibrary();renderFavorites();
  $("#track-count").textContent=tracks.length+" треков · включая открытый каталог Audius";
}
function playTrack(id){const index=tracks.findIndex(t=>t.id===id);if(index<0)return;queue=tracks;currentIndex=index;const t=tracks[index];audio.src=t.audio_url;audio.play().then(()=>{$("#play").textContent="Ⅱ"}).catch(()=>toast("Не удалось воспроизвести аудио по этой ссылке"));$("#player-title").textContent=t.title;$("#player-artist").textContent=t.artist;$("#player-cover").innerHTML=t.cover_url?'<img src="'+safeText(t.cover_url)+'" style="width:100%;height:100%;object-fit:cover;border-radius:9px">':"♫";$("#player-like").classList.toggle("liked",favorites.has(t.id))}
function nextTrack(){if(!queue.length)return;currentIndex=shuffle?Math.floor(Math.random()*queue.length):(currentIndex+1)%queue.length;playTrack(queue[currentIndex].id)}
async function toggleFavorite(id){
  if(String(id).startsWith("audius:")){
    if(externalLikes.has(id))externalLikes.delete(id);else externalLikes.add(id);
    localStorage.setItem("musio-audius-likes",JSON.stringify([...externalLikes]));
    favorites=new Set([...favorites].filter(x=>!String(x).startsWith("audius:")));
    externalLikes.forEach(x=>favorites.add(x));
    renderHome();renderFavorites();renderTracks(filtered($("#main-search").value),"#search-results");
    if(queue[currentIndex]?.id===id)$("#player-like").classList.toggle("liked",favorites.has(id));
    return;
  }
  if(!user){toast("Войди, чтобы сохранять избранное");$("#auth-dialog").showModal();return}
  if(favorites.has(id)){const {error}=await db.from("favorites").delete().eq("user_id",user.id).eq("track_id",id);if(error){toast(error.message);return}favorites.delete(id)}
  else{const {error}=await db.from("favorites").insert({user_id:user.id,track_id:id});if(error){toast(error.message);return}favorites.add(id)}
  renderHome();renderFavorites();renderTracks(filtered($("#main-search").value),"#search-results");
  if(queue[currentIndex]?.id===id)$("#player-like").classList.toggle("liked",favorites.has(id))
}
function openPlaylist(){if(!user){toast("Сначала войди в аккаунт");$("#auth-dialog").showModal();return}$("#playlist-dialog").showModal()}
async function createPlaylist(e){e.preventDefault();const title=$("#playlist-name").value.trim();if(!title||!user)return;const {error}=await db.from("playlists").insert({user_id:user.id,title,description:$("#playlist-description").value.trim()||null});if(error){toast(error.message);return}$("#playlist-dialog").close();$("#playlist-form").reset();toast("Плейлист создан");await loadData()}
function openAuth(){authMode="login";updateAuthDialog();$("#auth-dialog").showModal()}
function updateAuthDialog(){$("#auth-title").textContent=authMode==="login"?"С возвращением":"Создай свой аккаунт";$("#auth-subtitle").textContent=authMode==="login"?"Войди, чтобы сохранить свою музыку.":"Зарегистрируйся, чтобы собирать свою музыку.";$("#auth-submit").innerHTML=(authMode==="login"?"Войти":"Зарегистрироваться")+' <span>→</span>' ;$("#auth-switch").textContent=authMode==="login"?"Нет аккаунта? Зарегистрироваться":"Уже есть аккаунт? Войти"}
async function authSubmit(e){e.preventDefault();if(!db){toast("Supabase не подключён");return}const email=$("#auth-email").value.trim(),password=$("#auth-password").value;let result;if(authMode==="login"){result=await db.auth.signInWithPassword({email,password})}else{result=await db.auth.signUp({email,password,options:{emailRedirectTo:SITE_URL}})}if(result.error){const msg=result.error.message||"Не удалось выполнить вход";toast(msg.includes("email_address_not_authorized")?"Supabase пока отправляет письма только адресам команды проекта. Нужен SMTP.":msg);return}if(authMode==="signup"&&!result.data.session){toast("Письмо отправлено, если адрес разрешён почтовыми настройками Supabase. Проверь «Спам».");$("#auth-dialog").close();return}$("#auth-dialog").close();toast(authMode==="login"?"Ты вошёл в MUSIO":"Аккаунт создан");await loadData()}
async function signOut(){await db.auth.signOut();toast("Ты вышел из аккаунта");await loadData()}
document.addEventListener("click",e=>{const nav=e.target.closest("[data-view]");if(nav)navigate(nav.dataset.view);const go=e.target.closest("[data-goto]");if(go)navigate(go.dataset.goto);const play=e.target.closest("[data-play]");if(play)playTrack(play.dataset.play);const like=e.target.closest("[data-like]");if(like)toggleFavorite(like.dataset.like);if(e.target.closest("[data-close]"))e.target.closest("dialog").close();if(e.target.id==="library-login")openAuth();if(e.target.closest("[data-playlist]"))toast("Открой плейлист из своей коллекции")});
$("#auth-button").addEventListener("click",()=>user?signOut():openAuth());$("#auth-form").addEventListener("submit",authSubmit);$("#auth-switch").addEventListener("click",()=>{authMode=authMode==="login"?"signup":"login";updateAuthDialog()});$("#playlist-form").addEventListener("submit",createPlaylist);$("#new-playlist").addEventListener("click",openPlaylist);$("#quick-create").addEventListener("click",openPlaylist);
$("#hero-explore").addEventListener("click",()=>navigate("search"));$("#quick-search").addEventListener("input",e=>{navigate("search");$("#main-search").value=e.target.value;renderTracks(filtered(e.target.value),"#search-results")});$("#main-search").addEventListener("input",async e=>{
  const query=e.target.value.trim();
  $("#search-title").textContent=query?"Результаты поиска":"Открытый каталог Audius";
  renderTracks(filtered(query),"#search-results");
  if(query.length>=2){
    try{
      const found=await fetchAudius(query);
      if($("#main-search").value.trim()!==query)return;
      const local=tracks.filter(t=>!String(t.id).startsWith("audius:"));
      const merged=[...local,...found];
      const unique=new Map(merged.map(t=>[t.id,t]));
      tracks=[...unique.values()];
      renderTracks(filtered(query),"#search-results");
    }catch(err){console.warn("Audius search failed",err)}
  }
});
$("#play").addEventListener("click",()=>{if(!audio.src){toast("Сначала выбери трек");return}if(audio.paused){audio.play();$("#play").textContent="Ⅱ"}else{audio.pause();$("#play").textContent="▶"}});$("#next").addEventListener("click",nextTrack);$("#prev").addEventListener("click",()=>{if(audio.currentTime>3){audio.currentTime=0}else if(queue.length){currentIndex=(currentIndex-1+queue.length)%queue.length;playTrack(queue[currentIndex].id)}});$("#shuffle").addEventListener("click",()=>{shuffle=!shuffle;$("#shuffle").style.color=shuffle?"#c0aaff":"";toast(shuffle?"Перемешивание включено":"Перемешивание выключено")});$("#repeat").addEventListener("click",()=>{repeat=!repeat;audio.loop=repeat;$("#repeat").style.color=repeat?"#c0aaff":""});$("#player-like").addEventListener("click",()=>{if(queue[currentIndex])toggleFavorite(queue[currentIndex].id)});$("#volume").addEventListener("input",e=>audio.volume=Number(e.target.value));$("#seek").addEventListener("input",e=>{if(audio.duration)audio.currentTime=audio.duration*Number(e.target.value)/100});audio.addEventListener("timeupdate",()=>{$("#current-time").textContent=time(audio.currentTime);$("#duration").textContent=time(audio.duration);$("#seek").value=audio.duration?audio.currentTime/audio.duration*100:0});audio.addEventListener("ended",()=>{if(!repeat)nextTrack()});audio.volume=.8;
if(db){db.auth.onAuthStateChange((_event,session)=>{const next=session?.user||null;if(next?.id!==user?.id)loadData()})}
loadData().catch(e=>{console.error(e);toast("Не удалось подключиться к MUSIO")});
const authHash=new URLSearchParams(window.location.hash.slice(1));
if(authHash.has("error_description"))toast("Ошибка подтверждения: "+decodeURIComponent(authHash.get("error_description").replace(/\+/g," ")));
else if(authHash.get("type")==="signup"||authHash.has("access_token"))toast("Почта подтверждена. Добро пожаловать в MUSIO!");

