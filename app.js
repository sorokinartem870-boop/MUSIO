/* MUSIO Messenger */
const SUPABASE_URL="https://nfnmcmgfvwvdflnjbsko.supabase.co",SUPABASE_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5mbm1jbWdmdnd2ZGZsbmpic2tvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4NDkwODEsImV4cCI6MjExMTQyNTA4MX0.0lx7Afa3Qc50pMBJQzqiICaJyasPUNQ0413OQGMA2sw";
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY),$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
let messageCache=new Map();
let user=null,profile=null,profileSettings={notifications_enabled:true,notification_sound:true,read_receipts:true,profile_visibility:"everyone",theme:"dark"},settingsSection="home",activeConversation=null,activeChannel=null,syncChannel=null,conversationCache=[],peopleTimer=null,chatTimer=null,registerMode=false,pendingVerificationEmail="",resendCooldownUntil=0,resendCooldownTimer=null;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(s){const n=$("#toast");n.textContent=s;n.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>n.classList.remove("show"),3000)}
function avatar(p,small=false){const url=p?.avatar_url,letter=(p?.display_name||p?.username||"?").trim()[0]?.toUpperCase()||"?";return '<div class="avatar '+(small?"avatar-small":"")+'">'+(url?'<img src="'+esc(url)+'" alt="">':esc(letter))+'</div>'}
function timeLabel(v){if(!v)return"";const d=new Date(v);return d.toDateString()===new Date().toDateString()?d.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}):d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"})}
function showAuth(reg=false){if(!user){$("#messenger-app").hidden=true;$("#mobile-nav").hidden=true;$("#landing").hidden=false}pendingVerificationEmail="";registerMode=reg;$("#auth-heading").textContent=reg?"Создать аккаунт":"С возвращением";$("#auth-description").textContent=reg?"Придумай username и пароль для MUSIO.":"Войди по username и паролю.";$("#password-field").hidden=false;$("#password").required=true;$("#password").autocomplete=reg?"new-password":"current-password";$("#register-fields").hidden=!reg;$("#verification-fields").hidden=true;$("#resend-code").hidden=true;$("#auth-switch").hidden=false;$("#auth-submit").textContent=reg?"Зарегистрироваться":"Войти";$("#auth-switch").textContent=reg?"Уже есть аккаунт? Войти":"Нет аккаунта? Зарегистрироваться";$("#auth-note").textContent="";$("#auth-modal").showModal();$("#username").required=true;$("#username").autocomplete="username"}
function switchPanel(p){const panels={chats:"#chat-panel",contacts:"#contacts-panel",settings:"#settings-panel"};if(!Object.prototype.hasOwnProperty.call(panels,p))p="chats";Object.entries(panels).forEach(([name,selector])=>{const el=$(selector);if(el)el.hidden=name!==p});$("#messenger-app").dataset.activePanel=p;if(p!=="chats")$("#chat-panel").classList.remove("chat-open");Array.from(document.querySelectorAll("[data-panel]")).forEach(b=>{const active=b.dataset.panel===p;b.classList.toggle("active",active);b.setAttribute("aria-current",active?"page":"false")});const title=$("#page-title");if(title)title.textContent=p==="chats"?"Чаты":p==="contacts"?"Поиск":"Профиль";if(p==="settings"){settingsSection="home";renderSettings()}const panel=$(panels[p]);if(panel)panel.scrollTop=0}
function renderSelf(){const p=profile||{};$("#profile-mini").innerHTML=avatar(p,true)+'<div class="profile-mini-copy"><b>'+esc(p.display_name||"Пользователь")+'</b><small>@'+esc(p.username||"user")+'</small></div>';const top=$("#top-profile");if(top){top.querySelector(".profile-top-avatar").innerHTML=p.avatar_url?'<img src="'+esc(p.avatar_url)+'" alt="">':esc((p.display_name||p.username||"?").trim()[0]?.toUpperCase()||"?");top.querySelector(".profile-top-label").textContent=p.display_name||"Профиль"}}function updateGuest(){$("#profile-mini").innerHTML='<div class="avatar avatar-small">?</div><div class="profile-mini-copy"><b>Гость</b><small>Войди, чтобы общаться</small></div>';const top=$("#top-profile");if(top){top.querySelector(".profile-top-avatar").textContent="?";top.querySelector(".profile-top-label").textContent="Профиль"}}function updateResendCooldown(){
 const btn=$("#resend-code");if(!btn)return;
 const left=Math.max(0,Math.ceil((resendCooldownUntil-Date.now())/1000));
 if(left>0){btn.disabled=true;btn.textContent="Повторить через "+left+" сек."}
 else{btn.disabled=false;btn.textContent="Отправить код повторно";if(resendCooldownTimer){clearInterval(resendCooldownTimer);resendCooldownTimer=null}}
}
function startResendCooldown(seconds=60){
 resendCooldownUntil=Date.now()+seconds*1000;
 if(resendCooldownTimer)clearInterval(resendCooldownTimer);
 updateResendCooldown();
 resendCooldownTimer=setInterval(updateResendCooldown,1000);
}
async function resendVerificationCode(){
 if(!pendingVerificationEmail)return;
 if(resendCooldownUntil>Date.now()){updateResendCooldown();return}
 const btn=$("#resend-code"),note=$("#auth-note");btn.disabled=true;note.classList.add("loading");note.textContent="Отправляем новый код…";
 try{
  const {error}=await db.auth.resend({type:"signup",email:pendingVerificationEmail});if(error)throw error;
  note.textContent="Новый код отправлен. Проверь входящие и папку «Спам». Повторная отправка будет доступна через минуту.";
  startResendCooldown(60);
 }catch(e){
  const message=e?.message||"Не удалось отправить код повторно.";
  if(/rate.?limit|too many|email.*limit/i.test(message)){
   startResendCooldown(60);
   note.textContent="Сработало ограничение почтовых отправок Supabase. Подожди и попробуй позже. Таймер защищает от частых повторных запросов, но не увеличивает серверный лимит.";
  }else{note.textContent=message;btn.disabled=false}
 }finally{note.classList.remove("loading");if(resendCooldownUntil>Date.now())updateResendCooldown()}
}
async function startSession(u){const {data,error}=await db.from("profiles").select("*").eq("id",u.id).maybeSingle();if(error)throw error;let nextProfile=data;if(!nextProfile){const uname=(u.user_metadata?.username||u.email?.split("@")[0]||"user").toLowerCase().replace(/[^a-z0-9_]/g,"_").slice(0,24);const ins=await db.from("profiles").insert({id:u.id,username:uname,display_name:u.user_metadata?.display_name||uname}).select().single();if(ins.error)throw ins.error;nextProfile=ins.data}user=u;profile=nextProfile;loadFavoriteChats();renderSelf();$("#connection-label").textContent="Подключаем…";$(".connection")?.classList.add("online");switchPanel("chats");enterMessenger(false);setupRealtimeSync();const results=await Promise.allSettled([loadProfileSettings(),loadConversations()]);if(results[0].status==="rejected")console.warn("Profile settings:",results[0].reason);if(results[1].status==="rejected"){console.warn("Conversations:",results[1].reason);$("#chat-list").innerHTML='<div class="welcome-empty"><b>Не удалось загрузить чаты</b><small>Проверь подключение и обнови страницу</small></div>'}$("#connection-label").textContent="В сети";renderSelf()}
function setupRealtimeSync(){if(syncChannel)db.removeChannel(syncChannel);syncChannel=db.channel("user-sync:"+user.id).on("postgres_changes",{event:"INSERT",schema:"public",table:"messages"},payload=>{if(conversationCache.some(c=>c.id===payload.new.conversation_id)){if(payload.new.sender_id!==user.id&&profileSettings.notifications_enabled&&document.hidden&&"Notification" in window&&Notification.permission==="granted")new Notification("Новое сообщение в MUSIO",{body:"У тебя новое сообщение",tag:payload.new.conversation_id});if(payload.new.sender_id!==user.id&&profileSettings.notification_sound&&document.hidden)playNotificationSound();if(activeConversation?.id===payload.new.conversation_id){appendMessage(payload.new);if(!document.hidden)markConversationRead(payload.new.conversation_id)}loadConversations().catch(e=>console.warn("Chat sync:",e.message))}}).on("postgres_changes",{event:"UPDATE",schema:"public",table:"messages"},payload=>{if(conversationCache.some(c=>c.id===payload.new.conversation_id)){if(activeConversation?.id===payload.new.conversation_id)updateMessageInView(payload.new);loadConversations().catch(e=>console.warn("Chat update:",e.message))}}).on("postgres_changes",{event:"INSERT",schema:"public",table:"conversation_members",filter:"user_id=eq."+user.id},()=>loadConversations().catch(e=>console.warn("Membership sync:",e.message))).on("postgres_changes",{event:"DELETE",schema:"public",table:"conversation_members",filter:"user_id=eq."+user.id},()=>{if(activeConversation?.is_group)refreshGroupState(activeConversation.id).catch(e=>console.warn("Membership sync:",e.message));else loadConversations().catch(e=>console.warn("Membership sync:",e.message))}).subscribe()}
async function signOut(){if(callState!=="idle")await finishAudioCall("ended",true);if(callChannel){await db.removeChannel(callChannel);callChannel=null;callTopicConversation=null}if(syncChannel){await db.removeChannel(syncChannel);syncChannel=null}if(activeChannel)await db.removeChannel(activeChannel);activeChannel=null;await db.auth.signOut();user=null;profile=null;conversationCache=[];messageCache.clear();activeConversation=null;updateGuest();$("#chat-list").innerHTML='<div class="welcome-empty"><span>✦</span><b>Войди, чтобы увидеть диалоги</b></div>';renderEmptyConversation();$("#connection-label").textContent="Не подключено";$(".connection").classList.remove("online");returnToLanding();toast("Ты вышел из аккаунта")}
function renderEmptyConversation(){$("#conversation").innerHTML='<div class="conversation-empty"><div class="empty-art">m.</div><h2>Твои разговоры — в одном месте</h2><p>Выбери диалог слева или начни новый, чтобы написать кому-нибудь.</p><button class="primary-btn" id="empty-new-chat">✉ Написать сообщение</button></div>';$("#chat-panel").classList.remove("chat-open")}
async function loadConversations(){if(!user)return;const {data:mine,error}=await db.from("conversation_members").select("conversation_id,last_read_at").eq("user_id",user.id);if(error)throw error;const ids=(mine||[]).map(x=>x.conversation_id);if(!ids.length){conversationCache=[];renderChatList();return}const [cr,mr,sr]=await Promise.all([db.from("conversations").select("*").in("id",ids).order("updated_at",{ascending:false}),db.from("conversation_members").select("conversation_id,user_id,last_read_at").in("conversation_id",ids),db.from("messages").select("conversation_id,body,sender_id,created_at").in("conversation_id",ids).order("created_at",{ascending:false}).limit(500)]);if(cr.error)throw cr.error;if(mr.error)throw mr.error;if(sr.error)throw sr.error;const convs=cr.data||[],memberRows=mr.data||[],msgs=sr.data||[],otherIds=[...new Set(memberRows.filter(x=>x.user_id!==user.id).map(x=>x.user_id))];const {data:profiles,error:pe}=otherIds.length?await db.from("profiles").select("id,username,display_name,avatar_url").in("id",otherIds):{data:[],error:null};if(pe)throw pe;const profileById=new Map((profiles||[]).map(p=>[p.id,p]));conversationCache=convs.map(c=>{const members=memberRows.filter(m=>m.conversation_id===c.id),people=members.filter(m=>m.user_id!==user.id).map(m=>profileById.get(m.user_id)).filter(Boolean),last=msgs.find(m=>m.conversation_id===c.id),mineRow=members.find(m=>m.user_id===user.id);return {...c,members:people,other:people[0]||null,last,unread:!!(last&&last.sender_id!==user.id&&(!mineRow?.last_read_at||new Date(last.created_at)>new Date(mineRow.last_read_at)))}});renderChatList()}
function favoritesStorageKey(){return "musio:favorites:"+user?.id}
function loadFavoriteChats(){try{const saved=JSON.parse(localStorage.getItem(favoritesStorageKey())||"[]");favoriteChats=new Set(Array.isArray(saved)?saved:[])}catch{favoriteChats=new Set()}}
function toggleFavoriteChat(id){if(favoriteChats.has(id))favoriteChats.delete(id);else favoriteChats.add(id);try{localStorage.setItem(favoritesStorageKey(),JSON.stringify([...favoriteChats]))}catch{}renderChatList();toast(favoriteChats.has(id)?"Добавлено в избранное":"Убрано из избранного")}
function chatItemHtml(c){const favorite=favoriteChats.has(c.id),title=c.is_group?(c.title||"Группа"):(c.other?.display_name||c.other?.username||"Диалог"),preview=c.last?((c.last.sender_id===user.id?"Вы: ":c.is_group?((c.members||[]).find(p=>p.id===c.last.sender_id)?.display_name||"Участник")+": ":"")+c.last.body):(c.is_group?"Групповой чат":"Начните переписку");return '<div class="chat-row"><button class="chat-item '+(activeConversation?.id===c.id?"active":"")+'" data-open-chat="'+esc(c.id)+'">'+(c.is_group?'<span class="group-avatar group-avatar-small">♧</span>':avatar(c.other,true))+'<span class="chat-item-copy"><span class="chat-item-top"><b>'+esc(title)+'</b><time>'+timeLabel(c.last?.created_at)+'</time></span><small class="chat-preview">'+esc(preview)+'</small></span>'+(c.unread?'<span class="unread-dot" aria-label="Непрочитанные сообщения"></span>':"")+'</button><button type="button" class="favorite-toggle '+(favorite?"is-favorite":"")+'" data-favorite-chat="'+esc(c.id)+'" aria-label="'+(favorite?"Убрать из избранного":"В избранное")+'" title="'+(favorite?"Убрать из избранного":"В избранное")+'">★</button></div>'}
let activeChatFilter="all";
function renderChatList(){
 const q=($("#chat-search")?.value||"").toLowerCase();
 const matches=conversationCache.filter(c=>((c.title||"")+" "+(c.other?.display_name||"")+" "+(c.other?.username||"")+" "+(c.members||[]).map(p=>(p.display_name||"")+" "+(p.username||"")).join(" ")+" "+(c.last?.body||"")).toLowerCase().includes(q));
 const filtered=matches.filter(c=>activeChatFilter==="groups"?c.is_group:activeChatFilter==="personal"?!c.is_group:activeChatFilter==="unread"?c.unread:true);
 const favorites=filtered.filter(c=>favoriteChats.has(c.id)),regular=filtered.filter(c=>!favoriteChats.has(c.id));
 $("#chat-total").textContent=conversationCache.length+" чатов";
 const section=(title,items)=>items.length?'<div class="chat-section-label">'+title+'</div>'+items.map(chatItemHtml).join(""):"";
 const savedRow='<div class="chat-row saved-chat-row"><button type="button" class="chat-item saved-chat-item" data-open-saved><span class="saved-chat-avatar">★</span><span class="chat-item-copy"><span class="chat-item-top"><b>Избранное</b><time>Личное</time></span><small class="chat-preview">Сохранённые заметки и сообщения</small></span></button></div>';
 $("#chat-list").innerHTML=savedRow+(filtered.length?(section("ИЗБРАННОЕ",favorites)+section("ВСЕ СООБЩЕНИЯ",regular)):'<div class="welcome-empty"><span>✦</span><b>'+(conversationCache.length?"Ничего не найдено":"Пока нет диалогов")+'</b><small>'+(conversationCache.length?"Для этого фильтра пока нет чатов":"Начни новый разговор")+'</small></div>');
}
function savedMessagesKey(){return "musio:saved-messages:"+user?.id}
function readSavedMessages(){try{const data=JSON.parse(localStorage.getItem(savedMessagesKey())||"[]");return Array.isArray(data)?data:[]}catch{return []}}
function openSavedMessages(){
 activeConversation=null;
 if(activeChannel){db.removeChannel(activeChannel);activeChannel=null}
 const rows=readSavedMessages();
 $("#conversation").innerHTML='<header class="conversation-head"><span class="saved-chat-avatar">★</span><div class="user-info"><b>Избранное</b><small>Личные заметки и сохранённые сообщения</small></div><button class="icon-btn" id="back-to-list" aria-label="Назад">←</button></header><div class="messages saved-messages" id="saved-messages">'+(rows.map(x=>'<article class="message mine saved-note"><p>'+esc(x.text)+'</p><time>'+new Date(x.created_at).toLocaleString()+'</time></article>').join("")||'<div class="welcome-empty"><b>Здесь будет твоё избранное</b><small>Сохраняй сюда важные мысли и сообщения</small></div>')+'</div><form class="composer" id="saved-composer"><textarea id="saved-message-input" rows="1" maxlength="4000" placeholder="Написать заметку…" aria-label="Заметка"></textarea><button class="send-btn" aria-label="Сохранить">➤</button></form>';
 $("#chat-panel").classList.add("chat-open");
 const box=$("#saved-messages");if(box)box.scrollTop=box.scrollHeight;
}
function saveFavoriteNote(e){
 e.preventDefault();const input=$("#saved-message-input"),textValue=input?.value.trim();if(!textValue)return;
 const rows=readSavedMessages();rows.push({text:textValue,created_at:new Date().toISOString()});
 try{localStorage.setItem(savedMessagesKey(),JSON.stringify(rows))}catch{toast("Не удалось сохранить заметку в этом браузере");return}
 openSavedMessages();
}
async function markConversationRead(id){if(!user||!id)return;const now=new Date().toISOString();const {error}=await db.from("conversation_members").update({last_read_at:now}).eq("conversation_id",id).eq("user_id",user.id);if(error){console.warn("Read receipt:",error.message);return}const c=conversationCache.find(x=>x.id===id);if(c){c.unread=false;const own=(c.membership||{});own.last_read_at=now;c.membership=own;renderChatList()}}
async function openConversation(id){const c=conversationCache.find(x=>x.id===id);if(!c)return;activeConversation=c;if(activeChannel){await db.removeChannel(activeChannel);activeChannel=null}const title=c.is_group?(c.title||"Группа"):(c.other?.display_name||"Диалог"),subtitle=c.is_group?("Группа · "+((c.members||[]).length+1)+" участников"):("@"+(c.other?.username||""));$("#conversation").innerHTML='<header class="conversation-head">'+(c.is_group?'<span class="group-avatar">♧</span>':avatar(c.other,true))+'<div class="user-info"><b>'+esc(title)+'</b><small>'+esc(subtitle)+'</small></div>'+(c.is_group?"":'<button class="call-action-btn" id="start-audio-call" aria-label="Аудиозвонок">☎</button>')+(c.is_group?'<button class="icon-btn" id="group-info-open" aria-label="Информация о группе" title="Информация о группе">ⓘ</button>':"")+'<button class="icon-btn" id="back-to-list" aria-label="Назад">←</button></header><div class="messages" id="messages"><div class="welcome-empty">Загружаем сообщения…</div></div><form class="composer" id="composer"><div class="attach-wrap"><button type="button" class="composer-tool attach-main" id="attach-file" aria-label="Вложения" title="Вложения">＋</button><div class="attach-menu" id="attach-menu" hidden><button type="button" data-media-action="photo"><span>▧</span><b>Фото</b></button><button type="button" data-media-action="video"><span>▶</span><b>Видео</b></button><button type="button" data-media-action="file"><span>📎</span><b>Файл</b></button><button type="button" data-media-action="voice"><span>🎙</span><b>Голосовое</b></button><button type="button" data-media-action="video-note"><span>◉</span><b>Видеокружок</b></button></div></div><input id="chat-file-input" type="file" hidden><textarea id="message-input" rows="1" maxlength="4000" placeholder="Сообщение" aria-label="Сообщение"></textarea><button type="button" class="composer-tool" id="emoji-toggle" aria-label="Эмодзи">☺</button><button type="button" class="composer-tool sticker-toggle" id="sticker-toggle" aria-label="Стикеры">▢</button><button class="send-btn" aria-label="Отправить">➤</button><div class="paper-emoji-tray" id="paper-emoji-tray" hidden><button type="button">😀</button><button type="button">🥹</button><button type="button">❤️</button><button type="button">✨</button><button type="button">👍</button><button type="button">😂</button><button type="button">🌿</button><button type="button">🎧</button></div><div class="paper-sticker-tray" id="paper-sticker-tray" hidden><button type="button">✦</button><button type="button">♡</button><button type="button">☀</button><button type="button">☁</button><button type="button">✿</button><button type="button">★</button><div class="media-recording-ui" id="media-recording-ui" hidden><span id="media-recording-label">Идёт запись…</span><button type="button" id="media-recording-cancel">Отмена</button><button type="button" id="media-recording-stop">Готово</button></div>';$("#chat-panel").classList.add("chat-open");renderChatList();await loadMessages(id);activeChannel=db.channel("messages:"+id).on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:"conversation_id=eq."+id},payload=>{if(activeConversation?.id===id)appendMessage(payload.new)}).on("postgres_changes",{event:"UPDATE",schema:"public",table:"messages",filter:"conversation_id=eq."+id},payload=>{if(activeConversation?.id===id)updateMessageInView(payload.new)}).on("postgres_changes",{event:"*",schema:"public",table:"conversation_members",filter:"conversation_id=eq."+id},()=>refreshGroupState(id).catch(e=>console.warn("Group membership sync:",e.message))).subscribe();if(!c.is_group)await ensureCallChannel(id);$("#message-input").focus()}

let callChannel=null,callTopicConversation=null,callPeer=null,callLocalStream=null,callRemoteStream=null,callState="idle",callId=null,callInitiator=null,callStartedAt=0,callTimer=null,callRingTimer=null,callCandidates=[],callRemoteProfile=null,callMuted=false;
const callIceConfig={iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}]};
async function ensureCallChannel(id){
 if(callChannel&&callTopicConversation===id)return;
 if(callState!=="idle")return;
 if(callChannel)await db.removeChannel(callChannel);
 callTopicConversation=id;callChannel=db.channel("musio-call:"+id,{config:{private:true,broadcast:{ack:true,self:false}}});
 ["call-invite","call-accept","call-reject","call-end","webrtc-offer","webrtc-answer","webrtc-ice"].forEach(event=>callChannel.on("broadcast",{event},p=>handleCallSignal(event,p?.payload||p)));
 await new Promise((resolve,reject)=>callChannel.subscribe(status=>{if(status==="SUBSCRIBED")resolve();else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")reject(Error("Не удалось подключить канал звонка"))}));
}
async function sendCallSignal(event,payload){if(!callChannel)throw Error("Канал звонка не подключён");const r=await callChannel.send({type:"broadcast",event,payload});if(r!=="ok")throw Error("Не удалось отправить сигнал звонка")}
function callOverlay(mode,status){
 let o=$("#musio-call-overlay");if(!o){o=document.createElement("section");o.id="musio-call-overlay";o.className="musio-call-overlay";$("#messenger-app").appendChild(o)}
 const p=callRemoteProfile||activeConversation?.other||{};
 o.innerHTML='<div class="call-orbit call-orbit-one"></div><div class="call-orbit call-orbit-two"></div><div class="call-content"><div class="call-kicker"><span class="call-live-dot"></span>MUSIO VOICE</div><div class="call-avatar-wrap">'+avatar(p)+'</div><h2>'+esc(p.display_name||p.username||"Собеседник")+'</h2><p class="call-status" id="call-status">'+esc(status)+'</p><div class="call-timer" id="call-timer">00:00</div><div class="call-wave"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="call-controls">'+(mode==="incoming"?'<button class="call-control reject" id="call-reject">×</button><button class="call-control accept" id="call-accept">☎</button>':'<button class="call-control mute" id="call-mute">♩</button><button class="call-control hangup" id="call-hangup">☎</button>')+'</div><small class="call-privacy">🔒 Звонок не записывается и не сохраняется</small></div><audio id="call-remote-audio" autoplay playsinline></audio>';
}
function setCallStatus(s){const e=$("#call-status");if(e)e.textContent=s}
function startCallTimer(){callStartedAt=Date.now();clearInterval(callTimer);callTimer=setInterval(()=>{const e=$("#call-timer");if(e){const n=Math.floor((Date.now()-callStartedAt)/1000);e.textContent=String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")}},500)}
async function createCallPeer(){
 if(callPeer)return callPeer;
 callPeer=new RTCPeerConnection(callIceConfig);callLocalStream?.getTracks().forEach(t=>callPeer.addTrack(t,callLocalStream));
 callPeer.ontrack=e=>{callRemoteStream=e.streams?.[0]||new MediaStream([e.track]);const a=$("#call-remote-audio");if(a){a.srcObject=callRemoteStream;a.play().catch(()=>{})}if(callState!=="connected"){callState="connected";setCallStatus("На связи");startCallTimer()}};
 callPeer.onicecandidate=e=>{if(e.candidate&&callId)sendCallSignal("webrtc-ice",{callId,candidate:e.candidate.toJSON()}).catch(()=>{})};
 callPeer.onconnectionstatechange=()=>{if(callPeer?.connectionState==="failed")endAudioCall()};
 return callPeer;
}
async function startAudioCall(){
 if(!user||!activeConversation?.other){toast("Открой личный диалог, чтобы позвонить");return}if(callState!=="idle")return;
 try{await ensureCallChannel(activeConversation.id);if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error("Браузер не поддерживает аудиозвонки");
 callLocalStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
 callId=crypto.randomUUID?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2);callInitiator=user.id;callRemoteProfile=activeConversation.other;callState="outgoing";callOverlay("outgoing","Вызов…");
 await sendCallSignal("call-invite",{callId,from:user.id,to:activeConversation.other.id});
 callRingTimer=setTimeout(()=>{if(callState==="outgoing")finishAudioCall("no-answer",true)},45000);
 }catch(e){await cleanupCallResources();callState="idle";$("#musio-call-overlay")?.remove();toast(e.message||"Не удалось начать звонок")}
}
async function acceptAudioCall(){if(callState!=="incoming")return;clearTimeout(callRingTimer);try{callLocalStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});callState="connecting";callOverlay("outgoing","Подключаемся…");await createCallPeer();await sendCallSignal("call-accept",{callId,from:user.id})}catch(e){toast(e.message||"Не удалось подключить микрофон");await finishAudioCall("rejected",true)}}
async function rejectAudioCall(){if(callState!=="incoming")return;await sendCallSignal("call-reject",{callId,from:user.id}).catch(()=>{});await finishAudioCall("rejected",false)}
async function handleCallSignal(event,p){
 if(!p||!activeConversation)return;
 if(event==="call-invite"){if(p.to!==user?.id||callState!=="idle"||activeConversation.id!==callTopicConversation)return;callId=p.callId;callInitiator=p.from;callRemoteProfile=activeConversation.other;callState="incoming";callOverlay("incoming","Входящий аудиозвонок");callRingTimer=setTimeout(()=>{if(callState==="incoming")finishAudioCall("missed",false)},45000);return}
 if(p.callId!==callId)return;
 try{
  if(event==="call-accept"&&callInitiator===user.id&&callState==="outgoing"){clearTimeout(callRingTimer);callState="connecting";setCallStatus("Соединяем…");const pc=await createCallPeer();const offer=await pc.createOffer();await pc.setLocalDescription(offer);await sendCallSignal("webrtc-offer",{callId,description:pc.localDescription})}
  else if(event==="webrtc-offer"&&callInitiator!==user.id){const pc=await createCallPeer();await pc.setRemoteDescription(new RTCSessionDescription(p.description));for(const c of callCandidates.splice(0))await pc.addIceCandidate(new RTCIceCandidate(c));const answer=await pc.createAnswer();await pc.setLocalDescription(answer);await sendCallSignal("webrtc-answer",{callId,description:pc.localDescription})}
  else if(event==="webrtc-answer"&&callInitiator===user.id&&callPeer){await callPeer.setRemoteDescription(new RTCSessionDescription(p.description));for(const c of callCandidates.splice(0))await callPeer.addIceCandidate(new RTCIceCandidate(c))}
  else if(event==="webrtc-ice"&&p.candidate){if(callPeer?.remoteDescription)await callPeer.addIceCandidate(new RTCIceCandidate(p.candidate));else callCandidates.push(p.candidate)}
  else if(event==="call-reject")await finishAudioCall("rejected",false);
  else if(event==="call-end")await finishAudioCall(p.reason||"ended",false);
 }catch(e){console.warn("Call signal",e);toast("Проблема соединения");await finishAudioCall("failed",true)}
}
function toggleCallMute(){if(!callLocalStream)return;callMuted=!callMuted;callLocalStream.getAudioTracks().forEach(t=>t.enabled=!callMuted);const b=$("#call-mute");if(b){b.classList.toggle("is-muted",callMuted);b.textContent=callMuted?"⌁":"♩"}}
async function cleanupCallResources(){
 clearInterval(callTimer);clearTimeout(callRingTimer);callTimer=callRingTimer=null;
 if(callPeer){callPeer.ontrack=null;callPeer.onicecandidate=null;callPeer.close()}callPeer=null;
 [callLocalStream,callRemoteStream].forEach(s=>s?.getTracks?.().forEach(t=>t.stop()));callLocalStream=callRemoteStream=null;callCandidates=[];callMuted=false;
 const a=$("#call-remote-audio");if(a){a.pause();a.srcObject=null;a.removeAttribute("src")}
}
async function logCallToChat(reason,duration,id){
 if(!activeConversation||!id)return;
 const time=String(Math.floor(duration/60)).padStart(2,"0")+":"+String(duration%60).padStart(2,"0");
 const tail=reason==="rejected"?" · отклонён":reason==="no-answer"||reason==="missed"?" · нет ответа":reason==="failed"?" · ошибка соединения":" · завершён";
 const {data,error}=await db.from("messages").insert({conversation_id:activeConversation.id,sender_id:user.id,body:"Аудиозвонок · "+time+tail,message_type:"call"}).select().single();
 if(error){console.warn("Call log",error);return}appendMessage(data);loadConversations().catch(()=>{});
}
async function finishAudioCall(reason="ended",notify=true){
 if(callState==="idle")return;const wasCaller=callInitiator===user?.id,duration=callStartedAt?Math.max(0,Math.floor((Date.now()-callStartedAt)/1000)):0,oldId=callId;
 if(notify&&oldId)await sendCallSignal("call-end",{callId:oldId,from:user?.id,reason}).catch(()=>{});
 callState="idle";callId=null;callInitiator=null;callStartedAt=0;callRemoteProfile=null;await cleanupCallResources();$("#musio-call-overlay")?.remove();
 if(wasCaller)await logCallToChat(reason,duration,oldId);
}
function endAudioCall(){if(callState!=="idle")finishAudioCall("ended",true)}
window.addEventListener("pagehide",()=>{clearInterval(callTimer);clearTimeout(callRingTimer);if(callPeer)callPeer.close();[callLocalStream,callRemoteStream].forEach(s=>s?.getTracks?.().forEach(t=>t.stop()))});

async function loadMessages(id){const {data,error}=await db.from("messages").select("id,conversation_id,sender_id,body,created_at,edited_at,deleted_at,message_type,media_path,media_mime_type,media_file_name,media_duration_seconds").eq("conversation_id",id).order("created_at",{ascending:true}).limit(300);if(error){toast(error.message);return}const box=$("#messages");const ready=await Promise.all((data||[]).map(prepareMediaMessage));messageCache=new Map(ready.map(m=>[m.id,m]));box.innerHTML=ready.map(messageHtml).join("")||'<div class="welcome-empty"><b>Это начало вашей истории</b><small>Отправь первое сообщение</small></div>';box.scrollTop=box.scrollHeight;if(activeConversation?.id===id)await markConversationRead(id)}
async function prepareMediaMessage(m){if(m.media_path&&!m.deleted_at){const {data,error}=await db.storage.from("chat-media").createSignedUrl(m.media_path,3600);if(!error)m.media_url=data.signedUrl}return m}
function messageHtml(m){
 const sender=activeConversation?.is_group?(activeConversation.members||[]).find(p=>p.id===m.sender_id):null;
 const author=sender?'<small class="message-author">'+esc(sender.display_name||sender.username)+'</small>':"";
 if(m.message_type==="call")return '<article class="message call-log '+(m.sender_id===user.id?"mine":"")+'" data-message="'+m.id+'"><span class="call-log-icon">☎</span><div><b>'+esc(m.body||"Аудиозвонок")+'</b><small>Без записи · только история вызова</small></div><time>'+timeLabel(m.created_at)+'</time></article>';
 const deleted=!!m.deleted_at;
 let media="";
 if(!deleted&&m.media_url){
  if(m.message_type==="image")media='<a class="message-media-link" href="'+esc(m.media_url)+'" target="_blank" rel="noopener"><img class="message-image" src="'+esc(m.media_url)+'" alt="'+esc(m.media_file_name||"Фото")+'" loading="lazy"></a>';
  else if(m.message_type==="video_note")media='<video class="message-video-note" src="'+esc(m.media_url)+'" controls playsinline preload="metadata"></video>';
  else if(m.message_type==="video")media='<video class="message-video" src="'+esc(m.media_url)+'" controls playsinline preload="metadata"></video>';
  else if(m.message_type==="audio")media='<audio class="message-audio" src="'+esc(m.media_url)+'" controls preload="metadata"></audio>';
  else media='<a class="message-file" href="'+esc(m.media_url)+'" target="_blank" rel="noopener" download="'+esc(m.media_file_name||"file")+'">📎 '+esc(m.media_file_name||"Скачать файл")+'</a>';
 }
 const body=deleted?"Сообщение удалено":(m.body&&m.body!=="Фото"&&m.body!=="Видео"&&m.body!=="Голосовое сообщение"&&m.body!=="Видеокружок"&&m.body!==m.media_file_name?'<p>'+esc(m.body)+'</p>':"");
 const mine=m.sender_id===user.id&&!deleted;
 const actions=mine?'<div class="message-actions">'+(m.message_type==="text"?'<button type="button" data-edit-message="'+m.id+'">Изменить</button>':"")+'<button type="button" data-delete-message="'+m.id+'">Удалить</button></div>':"";
 return '<article class="message '+(m.sender_id===user.id?"mine ":"")+(deleted?"deleted-message":"")+'" data-message="'+m.id+'">'+author+media+body+(m.edited_at&&!deleted?'<small class="message-edited">изменено</small>':"")+'<time>'+timeLabel(m.created_at)+'</time>'+actions+'</article>';
}
async function updateMessageInView(m){
 if(!m?.id)return;
 const ready=await prepareMediaMessage(m);
 messageCache.set(m.id,ready);
 const node=$("#messages [data-message='"+m.id+"']");
 if(node)node.outerHTML=messageHtml(ready);
 const c=conversationCache.find(x=>x.id===m.conversation_id);
 if(c&&(!c.last||c.last.id===m.id)){c.last=ready;renderChatList()}
}
async function editOwnMessage(id){
 const message=messageCache.get(id);
 if(!message||message.sender_id!==user.id||message.message_type!=="text"||message.deleted_at)return;
 const next=prompt("Измени текст сообщения:",message.body||"");
 if(next===null)return;
 const body=next.trim();
 if(!body){toast("Сообщение не может быть пустым");return}
 if(body.length>4000){toast("Максимум 4000 символов");return}
 const {data,error}=await db.from("messages").update({body}).eq("id",id).eq("sender_id",user.id).is("deleted_at",null).select("id,conversation_id,sender_id,body,created_at,edited_at,deleted_at,message_type,media_path,media_mime_type,media_file_name,media_duration_seconds").single();
 if(error){toast("Не удалось изменить сообщение: "+error.message);return}
 await updateMessageInView(data);
 toast("Сообщение изменено");
}
async function deleteOwnMessage(id){
 const message=messageCache.get(id);
 if(!message||message.sender_id!==user.id||message.deleted_at)return;
 if(!confirm("Удалить это сообщение у всех участников чата?"))return;
 const {data,error}=await db.from("messages").update({deleted_at:new Date().toISOString()}).eq("id",id).eq("sender_id",user.id).is("deleted_at",null).select("id,conversation_id,sender_id,body,created_at,edited_at,deleted_at,message_type,media_path,media_mime_type,media_file_name,media_duration_seconds").single();
 if(error){toast("Не удалось удалить сообщение: "+error.message);return}
 await updateMessageInView(data);
 toast("Сообщение удалено");
}
async function appendMessage(m){
 if($("#messages [data-message='"+m.id+"']"))return;
 const box=$("#messages");if(!box)return;
 box.querySelector(".welcome-empty")?.remove();
 const ready=await prepareMediaMessage(m);
 if(!$("#messages"))return;
 messageCache.set(ready.id,ready);
 box.insertAdjacentHTML("beforeend",messageHtml(ready));
 box.scrollTop=box.scrollHeight;
 const c=conversationCache.find(x=>x.id===m.conversation_id);
 if(c){c.last=ready;renderChatList()}
}
async function sendMessage(e){e.preventDefault();const input=$("#message-input"),body=input.value.trim();if(!body||!activeConversation)return;const btn=$("#composer .send-btn");btn.disabled=true;const {data,error}=await db.from("messages").insert({conversation_id:activeConversation.id,sender_id:user.id,body,message_type:"text"}).select().single();btn.disabled=false;if(error){toast("Не отправлено: "+error.message);return}input.value="";appendMessage(data);await loadConversations()}
let mediaRecorder=null,mediaStream=null,mediaChunks=[],mediaKind=null,mediaStartedAt=0,mediaClock=null;
function recordingUi(show,label=""){const ui=$("#media-recording-ui");if(!ui)return;ui.hidden=!show;$("#media-recording-label").textContent=label}
async function startMediaRecording(kind){if(!user||!activeConversation){toast("Сначала открой диалог");return}if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast("Запись не поддерживается этим браузером");return}try{mediaKind=kind;mediaChunks=[];mediaStream=await navigator.mediaDevices.getUserMedia(kind==="voice"?{audio:true}:{audio:true,video:{facingMode:"user"}});const preferred=kind==="voice"?"audio/webm;codecs=opus":"video/webm;codecs=vp8,opus";const mime=MediaRecorder.isTypeSupported(preferred)?preferred:"";mediaRecorder=new MediaRecorder(mediaStream,mime?{mimeType:mime}:undefined);mediaRecorder.ondataavailable=e=>{if(e.data?.size)mediaChunks.push(e.data)};mediaRecorder.onerror=()=>{cleanupMediaRecording();toast("Не удалось записать медиа")};mediaRecorder.onstop=async()=>{const recorderKind=mediaKind,blob=new Blob(mediaChunks,{type:mediaRecorder?.mimeType|| (recorderKind==="voice"?"audio/webm":"video/webm")}),duration=Math.max(1,Math.round((Date.now()-mediaStartedAt)/1000));cleanupMediaRecording();if(blob.size)await uploadChatMedia(new File([blob],(recorderKind==="voice"?"voice-":"video-note-")+Date.now()+ (blob.type.includes("mp4")?".mp4":".webm"),{type:blob.type}),recorderKind==="voice"?"audio":"video_note",duration)};mediaRecorder.start(250);mediaStartedAt=Date.now();recordingUi(true,kind==="voice"?"● Запись голосового…":"● Запись видеокружка…");clearInterval(mediaClock);mediaClock=setInterval(()=>{const sec=Math.floor((Date.now()-mediaStartedAt)/1000);const label=kind==="voice"?"● Голосовое · ":"● Видеокружок · ";const node=$("#media-recording-label");if(node)node.textContent=label+Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0");if(kind==="video_note"&&sec>=60)stopMediaRecording()},500)}catch(e){cleanupMediaRecording();toast(e.message?.includes("Permission")?"Разреши доступ к микрофону и камере в браузере":e.message||"Не удалось начать запись")}}
function cleanupMediaRecording(){clearInterval(mediaClock);mediaClock=null;try{mediaStream?.getTracks().forEach(t=>t.stop())}catch{}mediaStream=null;mediaRecorder=null;mediaChunks=[];mediaKind=null;recordingUi(false)}
function stopMediaRecording(){if(mediaRecorder&&mediaRecorder.state!=="inactive")mediaRecorder.stop()}
function cancelMediaRecording(){if(mediaRecorder){mediaRecorder.onstop=null;try{if(mediaRecorder.state!=="inactive")mediaRecorder.stop()}catch{}}cleanupMediaRecording()}
async function uploadChatMedia(file,typeOverride=null,duration=null){if(!user||!activeConversation||!file)return;if(file.size>50*1024*1024){toast("Файл больше 50 МБ");return}const mime=file.type||"application/octet-stream";let type=typeOverride||(mime.startsWith("image/")?"image":mime.startsWith("video/")?"video":mime.startsWith("audio/")?"audio":"file");const safeName=(file.name||"media").replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100)||"media";const path=activeConversation.id+"/"+user.id+"/"+crypto.randomUUID()+"-"+safeName;toast("Загружаю вложение…");const {error:uploadError}=await db.storage.from("chat-media").upload(path,file,{contentType:mime,upsert:false,cacheControl:"3600"});if(uploadError){toast("Не удалось загрузить: "+uploadError.message);return}const body=type==="image"?"Фото":type==="video"?"Видео":type==="audio"?"Голосовое сообщение":type==="video_note"?"Видеокружок":safeName;const {data,error}=await db.from("messages").insert({conversation_id:activeConversation.id,sender_id:user.id,body,message_type:type,media_path:path,media_mime_type:mime,media_file_name:safeName,media_duration_seconds:duration}).select().single();if(error){await db.storage.from("chat-media").remove([path]);toast("Файл загружен, но сообщение не отправлено: "+error.message);return}await appendMessage(data);await loadConversations()}
async function pickChatFile(kind){const input=$("#chat-file-input");if(!input)return;input.dataset.kind=kind;input.multiple=kind==="file";input.accept=kind==="photo"?"image/*":kind==="video"?"video/*":"*/*";input.click()}

async function searchPeople(q,target){if(!user){showAuth();return}if(q.trim().length<2){$(target).innerHTML='<div class="hint-card">Введи хотя бы 2 символа.</div>';return}const term=q.trim().replace(/[,%()]/g," ");const {data,error}=await db.from("profiles").select("id,username,display_name,avatar_url").or("username.ilike.%"+term+"%,display_name.ilike.%"+term+"%").eq("profile_visibility","everyone").neq("id",user.id).limit(20);if(error){$(target).innerHTML='<div class="hint-card">Не удалось найти пользователей.</div>';return}$(target).innerHTML=data.length?data.map(p=>personHtml(p,target==="#new-chat-results")).join(""):'<div class="hint-card">Пользователи не найдены.</div>'}
function personHtml(p,modal){return modal?'<button type="button" class="modal-person" data-start-chat="'+p.id+'">'+avatar(p,true)+'<span class="person-copy"><b>'+esc(p.display_name||p.username)+'</b><small>@'+esc(p.username)+'</small></span><span>↗</span></button>':'<article class="person-card">'+avatar(p)+'<span class="person-copy"><b>'+esc(p.display_name||p.username)+'</b><small>@'+esc(p.username)+'</small></span><button class="primary-btn" data-start-chat="'+p.id+'">Написать</button></article>'}
async function startChat(other){if(!user){showAuth(false);return}try{const {data,error}=await db.rpc("create_direct_conversation",{other_user:other});if(error)throw error;$("#new-chat-modal").close();await loadConversations();switchPanel("chats");await openConversation(data)}catch(e){toast(e.message||"Не удалось создать чат")}}
let groupSearchTimer=null,groupSelectedMembers=new Map();
async function searchGroupPeople(q){const box=$("#group-people-results");if(q.trim().length<2){box.innerHTML='<p>Введи имя или @ник, чтобы добавить участников</p>';return}const term=q.trim().replace(/[,%()]/g," ");const {data,error}=await db.from("profiles").select("id,username,display_name,avatar_url").or("username.ilike.%"+term+"%,display_name.ilike.%"+term+"%").eq("profile_visibility","everyone").neq("id",user.id).limit(30);if(error){box.innerHTML='<p>Не удалось найти пользователей.</p>';return}box.innerHTML=(data||[]).map(p=>'<button type="button" class="group-person '+(groupSelectedMembers.has(p.id)?"selected":"")+'" data-group-member="'+p.id+'">'+avatar(p,true)+'<span><b>'+esc(p.display_name||p.username)+'</b><small>@'+esc(p.username)+'</small></span><i>'+(groupSelectedMembers.has(p.id)?"✓":"＋")+'</i></button>').join("")||'<p>Пользователи не найдены.</p>'}
function renderGroupSelection(){const box=$("#group-selected");if(!box)return;box.innerHTML=[...groupSelectedMembers.values()].map(p=>'<button type="button" class="group-chip" data-remove-group-member="'+p.id+'">'+esc(p.display_name||p.username)+' <span>×</span></button>').join("");$("#group-create-submit").disabled=groupSelectedMembers.size<1}
async function createGroup(e){e.preventDefault();const title=$("#group-title").value.trim();if(title.length<1||title.length>60){toast("Название группы — до 60 символов");return}if(groupSelectedMembers.size<1){toast("Добавь минимум одного участника");return}const btn=$("#group-create-submit");btn.disabled=true;try{const {data,error}=await db.rpc("create_group_conversation",{group_title:title,member_ids:[...groupSelectedMembers.keys()]});if(error)throw error;$("#group-create-modal").close();$("#new-chat-modal").close();groupSelectedMembers.clear();$("#group-title").value="";$("#group-search").value="";renderGroupSelection();await loadConversations();switchPanel("chats");await openConversation(data);toast("Группа создана")}catch(err){toast(err.message||"Не удалось создать группу")}finally{btn.disabled=groupSelectedMembers.size<1}}

function renderGroupInfo(){const c=activeConversation;if(!c?.is_group)return;const owner=c.created_by===user.id;$("#group-info-title").textContent=c.title||"Группа";$("#group-info-subtitle").textContent=(c.members||[]).length+1+" участников";$("#group-rename-input").value=c.title||"";$("#group-rename-input").disabled=!owner;$("#group-rename-save").hidden=!owner;$("#group-add-section").hidden=!owner;$("#group-leave").hidden=owner;$("#group-delete").hidden=!owner;$("#group-owner-note").hidden=!owner;const people=[{id:user.id,username:profile?.username||"ты",display_name:profile?.display_name||"Ты",avatar_url:profile?.avatar_url||null},...(c.members||[])];$("#group-members-list").innerHTML=people.map(p=>'<div class="managed-member">'+avatar(p,true)+'<span><b>'+esc(p.display_name||p.username||"Пользователь")+'</b><small>@'+esc(p.username||"user")+(p.id===c.created_by?" · создатель":p.id===user.id?" · ты":"")+'</small></span>'+(owner&&p.id!==user.id&&p.id!==c.created_by?'<button type="button" class="managed-member-remove" data-remove-managed-member="'+p.id+'" aria-label="Удалить участника">×</button>':"")+'</div>').join("")}
function openGroupInfo(){if(!activeConversation?.is_group)return;renderGroupInfo();$("#group-info-modal").showModal()}
async function refreshGroupState(id){if(activeConversation?.id!==id)return;await loadConversations();const next=conversationCache.find(x=>x.id===id);if(!next){activeConversation=null;$("#group-info-modal")?.close();if(activeChannel){await db.removeChannel(activeChannel);activeChannel=null}renderEmptyConversation();return}activeConversation=next;const small=$("#conversation .conversation-head .user-info small");if(small)small.textContent="Группа · "+((next.members||[]).length+1)+" участников";if($("#group-info-modal")?.open)renderGroupInfo()}
let managedGroupSearchTimer=null;
async function searchManagedGroupPeople(q){const box=$("#managed-group-results");if(!box||!activeConversation?.is_group)return;if(q.trim().length<2){box.innerHTML='<p>Введи минимум два символа</p>';return}const term=q.trim().replace(/[,%()]/g," ");const {data,error}=await db.from("profiles").select("id,username,display_name,avatar_url").or("username.ilike.%"+term+"%,display_name.ilike.%"+term+"%").eq("profile_visibility","everyone").neq("id",user.id).limit(30);if(error){box.innerHTML='<p>Не удалось найти пользователей.</p>';return}const existing=new Set([user.id,...(activeConversation.members||[]).map(p=>p.id)]);const results=(data||[]).filter(p=>!existing.has(p.id));box.innerHTML=results.map(p=>'<button type="button" class="group-person" data-add-managed-member="'+p.id+'">'+avatar(p,true)+'<span><b>'+esc(p.display_name||p.username)+'</b><small>@'+esc(p.username)+'</small></span><i>＋</i></button>').join("")||'<p>Новых пользователей не найдено.</p>'}
async function addManagedGroupMember(id){const c=activeConversation;if(!c?.is_group||c.created_by!==user.id)return;const {error}=await db.rpc("add_group_member",{target_conversation:c.id,new_member:id});if(error){toast(error.message||"Не удалось добавить участника");return}$("#managed-group-search").value="";$("#managed-group-results").innerHTML='<p>Участник добавлен</p>';await refreshGroupState(c.id);toast("Участник добавлен в группу")}
async function renameManagedGroup(){const c=activeConversation;if(!c?.is_group||c.created_by!==user.id)return;const title=$("#group-rename-input").value.trim();if(!title||title.length>60){toast("Название должно быть от 1 до 60 символов");return}const {error}=await db.rpc("rename_group_conversation",{target_conversation:c.id,new_title:title});if(error){toast(error.message||"Не удалось переименовать группу");return}await refreshGroupState(c.id);toast("Название группы изменено")}
async function removeManagedGroupMember(id){const c=activeConversation;if(!c?.is_group||c.created_by!==user.id)return;const p=(c.members||[]).find(x=>x.id===id);if(!confirm("Удалить "+(p?.display_name||p?.username||"участника")+" из группы?"))return;const {error}=await db.rpc("remove_group_member",{target_conversation:c.id,member_to_remove:id});if(error){toast(error.message||"Не удалось удалить участника");return}await refreshGroupState(c.id);toast("Участник удалён")}
async function leaveManagedGroup(){const c=activeConversation;if(!c?.is_group||c.created_by===user.id)return;if(!confirm("Выйти из этой группы? Она исчезнет из твоего списка чатов."))return;const {error}=await db.rpc("leave_group_conversation",{target_conversation:c.id});if(error){toast(error.message||"Не удалось выйти из группы");return}$("#group-info-modal").close();if(activeChannel){await db.removeChannel(activeChannel);activeChannel=null}activeConversation=null;await loadConversations();renderEmptyConversation();toast("Ты вышел из группы")}
async function deleteManagedGroup(){const c=activeConversation;if(!c?.is_group||c.created_by!==user.id)return;if(!confirm("Удалить группу и всю её переписку для всех участников? Это действие нельзя отменить."))return;const {error}=await db.rpc("delete_group_conversation",{target_conversation:c.id});if(error){toast(error.message||"Не удалось удалить группу");return}$("#group-info-modal").close();if(activeChannel){await db.removeChannel(activeChannel);activeChannel=null}activeConversation=null;await loadConversations();renderEmptyConversation();toast("Группа удалена")}
function openNewChat(){if(!user){showAuth(false);return}$("#new-chat-search").value="";$("#new-chat-results").innerHTML='<p>Введите имя или @ник, чтобы найти человека</p>';$("#new-chat-modal").showModal();$("#new-chat-search").focus()}
function applyTheme(){const t=profileSettings.theme||"light",resolved=t==="system"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):t;document.documentElement.dataset.theme=resolved;document.documentElement.style.colorScheme=resolved}
function settingRow(k,t,d,i){return '<button class="profile-setting-row" data-profile-setting="'+k+'"><span class="profile-setting-icon">'+i+'</span><span><b>'+t+'</b><small>'+d+'</small></span><i>›</i></button>'}
function renderSettings(){if(!user){$("#settings-card").innerHTML='<p>Войди в аккаунт, чтобы открыть профиль.</p><button class="primary-btn" id="settings-login">Войти</button>';return}const p=profile||{},s=profileSettings;let c="";
if(settingsSection==="home"){c='<div class="profile-quick-actions"><button type="button" data-profile-action="search">⌕ Найти чат</button><button type="button" data-profile-action="new">✎ Создать чат</button></div><section class="profile-hero">'+avatar(p)+'<div class="profile-hero-copy"><b>'+esc(p.display_name||"Пользователь")+'</b><span>@'+esc(p.username||"user")+'</span><small>Профиль MUSIO</small></div><label class="profile-edit-jump" for="avatar-upload">Фото профиля</label><input id="avatar-upload" type="file" accept="image/png,image/jpeg,image/webp" hidden></section><section class="profile-section"><div class="profile-section-title">МОЙ ПРОФИЛЬ</div><form class="settings-form" id="settings-form"><label>Отображаемое имя<input id="settings-name" maxlength="40" value="'+esc(p.display_name||"")+'" required></label><label>Username<input value="@'+esc(p.username||"")+'" readonly disabled aria-readonly="true"><small class="profile-note">Username постоянный — изменить или удалить его нельзя.</small></label><button class="primary-btn">Сохранить имя</button></form>'+(p.avatar_url?'<button class="profile-remove-avatar" id="remove-avatar">Удалить фото профиля</button>':'')+'</section><section class="profile-section"><div class="profile-section-title">НАСТРОЙКИ</div>'+settingRow("notifications","Уведомления и звуки","Оповещения о новых сообщениях","♧")+settingRow("privacy","Конфиденциальность",s.profile_visibility==="everyone"?"Профиль виден всем":"Не показывается в поиске","◇")+settingRow("appearance","Оформление","Тема MUSIO: "+(s.theme==="dark"?"Тёмная":s.theme==="light"?"Светлая":"Как на устройстве"),"◐")+settingRow("data","Данные и память","Экспорт данных и очистка кэша","▤")+settingRow("devices","Устройства","Информация об этом устройстве и сеансе","▣")+'</section><button class="profile-logout" id="settings-logout">Выйти из аккаунта</button>'}
else{const titles={notifications:"Уведомления и звуки",privacy:"Конфиденциальность",appearance:"Оформление",data:"Данные и память",devices:"Устройства"};c='<button class="profile-back" id="back-settings">‹ Назад к профилю</button><section class="profile-section"><div class="profile-section-title">'+titles[settingsSection]+'</div>';
if(settingsSection==="notifications")c+='<div class="profile-pref-row"><span><b>Уведомления</b><small>Показывать уведомления о новых сообщениях</small></span><button class="profile-switch '+(s.notifications_enabled?"on":"")+'" data-pref="notifications_enabled" role="switch" aria-checked="'+s.notifications_enabled+'"></button></div><div class="profile-pref-row"><span><b>Звук уведомлений</b><small>Короткий сигнал при новом сообщении</small></span><button class="profile-switch '+(s.notification_sound?"on":"")+'" data-pref="notification_sound" role="switch" aria-checked="'+s.notification_sound+'"></button></div><p class="profile-note">Для системных уведомлений браузер должен разрешить их показ.</p>';
if(settingsSection==="privacy")c+='<div class="profile-pref-row"><span><b>Видимость профиля</b><small>При выборе скрытого режима профиль не появится в результатах поиска MUSIO.</small></span></div><select id="privacy-visibility" class="profile-select"><option value="everyone" '+(s.profile_visibility==="everyone"?"selected":"")+'>Всем пользователям</option><option value="nobody" '+(s.profile_visibility==="nobody"?"selected":"")+'>Скрыть из поиска</option></select><p class="profile-note">Username останется закреплён за аккаунтом.</p>';
if(settingsSection==="appearance")c+='<div class="profile-theme-grid"><button class="profile-theme-choice '+(s.theme==="dark"?"selected":"")+'" data-theme-choice="dark"><span class="theme-preview dark-preview"></span><b>Тёмная</b></button><button class="profile-theme-choice '+(s.theme==="light"?"selected":"")+'" data-theme-choice="light"><span class="theme-preview light-preview"></span><b>Светлая</b></button><button class="profile-theme-choice '+(s.theme==="system"?"selected":"")+'" data-theme-choice="system"><span class="theme-preview system-preview"></span><b>Как на устройстве</b></button></div>';
if(settingsSection==="data")c+='<p class="profile-note">Экспорт включает профиль, настройки, список чатов и доступную историю сообщений.</p><button class="primary-btn" id="export-data">Скачать мои данные</button><div class="profile-pref-row"><span><b>Очистить кэш сайта</b><small>Удаляет временные файлы в этом браузере. Аккаунт и сообщения не удаляются.</small></span></div><button class="profile-secondary-btn" id="clear-site-cache">Очистить кэш</button>';
if(settingsSection==="devices")c+='<div class="device-card"><span class="device-icon">▣</span><div><b>Это устройство</b><small>'+esc(navigator.userAgent.slice(0,100))+'</small><small>Текущий сеанс MUSIO</small></div><span class="device-current">Активно</span></div><p class="profile-note">Отдельный список всех устройств пока не поддерживается.</p><button class="profile-secondary-btn" id="logout-all-devices">Завершить все сеансы</button>';
c+='</section>'}
$("#settings-card").innerHTML='<div class="profile-page">'+c+'</div>'}
async function loadProfileSettings(){const {data,error}=await db.from("profile_settings").select("*").eq("user_id",user.id).maybeSingle();if(error)throw error;if(data)profileSettings=data;else{const {data:created,error:ie}=await db.from("profile_settings").insert({user_id:user.id}).select().single();if(ie)throw ie;profileSettings=created}applyTheme()}
async function persistProfileSettings(patch){if(!user){toast("Войди в аккаунт, чтобы сохранить настройку");return false}const previous={...profileSettings};profileSettings={...profileSettings,...patch};applyTheme();renderSettings();if(Object.prototype.hasOwnProperty.call(patch,"profile_visibility")){const {error:visibilityError}=await db.from("profiles").update({profile_visibility:patch.profile_visibility}).eq("id",user.id);if(visibilityError){profileSettings=previous;applyTheme();renderSettings();toast("Не удалось сохранить: "+visibilityError.message);return false}}const next={...profileSettings,user_id:user.id,updated_at:new Date().toISOString()};const {data,error}=await db.from("profile_settings").upsert(next,{onConflict:"user_id"}).select().single();if(error){profileSettings=previous;applyTheme();renderSettings();toast("Не удалось сохранить настройку: "+error.message);return false}profileSettings=data||next;applyTheme();renderSettings();return true}
async function uploadAvatar(file){if(!file)return;if(!["image/jpeg","image/png","image/webp"].includes(file.type)){toast("Выбери JPG, PNG или WebP");return}if(file.size>2097152){toast("Размер фото — максимум 2 МБ");return}const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg",path=user.id+"/"+Date.now()+"."+ext;const {error}=await db.storage.from("avatars").upload(path,file,{upsert:true,contentType:file.type,cacheControl:"3600"});if(error){toast(error.message);return}const {data}=db.storage.from("avatars").getPublicUrl(path);const up=await db.from("profiles").update({avatar_url:data.publicUrl}).eq("id",user.id).select().single();if(up.error){toast(up.error.message);return}profile=up.data;renderSelf();renderSettings();toast("Фото профиля обновлено")}
async function removeAvatar(){const {data,error}=await db.from("profiles").update({avatar_url:null}).eq("id",user.id).select().single();if(error){toast(error.message);return}profile=data;renderSelf();renderSettings();toast("Фото профиля удалено")}
async function exportUserData(){try{const {data:m,error}=await db.from("conversation_members").select("conversation_id").eq("user_id",user.id);if(error)throw error;const ids=(m||[]).map(x=>x.conversation_id);const [cs,ms]=ids.length?await Promise.all([db.from("conversations").select("*").in("id",ids),db.from("messages").select("*").in("conversation_id",ids).order("created_at",{ascending:true}).limit(5000)]):[{data:[],error:null},{data:[],error:null}];if(cs.error)throw cs.error;if(ms.error)throw ms.error;const blob=new Blob([JSON.stringify({exported_at:new Date().toISOString(),profile,settings:profileSettings,conversations:cs.data||[],messages:ms.data||[]},null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="musio-my-data.json";link.click();URL.revokeObjectURL(url);toast("Экспорт подготовлен")}catch(e){toast(e.message||"Не удалось экспортировать данные")}}
async function playNotificationSound(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=new C(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=740;gain.gain.setValueAtTime(.05,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.16);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.17);osc.onended=()=>ctx.close()}catch{}}

async function saveSettings(e){e.preventDefault();const display_name=$("#settings-name").value.trim();if(!display_name){toast("Укажи отображаемое имя");return}const {data,error}=await db.from("profiles").update({display_name}).eq("id",user.id).select().single();if(error){toast(error.message);return}profile=data;renderSelf();renderSettings();toast("Имя профиля сохранено")}

document.addEventListener("click",async e=>{const editMessage=e.target.closest("[data-edit-message]");if(editMessage){editOwnMessage(editMessage.dataset.editMessage);return}const deleteMessage=e.target.closest("[data-delete-message]");if(deleteMessage){deleteOwnMessage(deleteMessage.dataset.deleteMessage);return}if(e.target.closest("#start-audio-call")){startAudioCall();return}if(e.target.closest("#call-accept")){acceptAudioCall();return}if(e.target.closest("#call-reject")){rejectAudioCall();return}if(e.target.closest("#call-hangup")){endAudioCall();return}if(e.target.closest("#call-mute")){toggleCallMute();return}if(e.target.closest("#back-to-list")&&callState!=="idle"){toast("Сначала заверши звонок");return}const targetChat=e.target.closest("[data-open-chat]");if(targetChat&&callState!=="idle"&&targetChat.dataset.openChat!==activeConversation?.id){toast("Сначала заверши звонок");return}const panel=e.target.closest("[data-panel]");if(panel)switchPanel(panel.dataset.panel);const favorite=e.target.closest("[data-favorite-chat]");if(favorite){e.preventDefault();e.stopPropagation();toggleFavoriteChat(favorite.dataset.favoriteChat);return}if(e.target.closest("[data-open-saved]")){openSavedMessages();return}const open=e.target.closest("[data-open-chat]");if(open){$("#global-search-modal")?.close();openConversation(open.dataset.openChat)}const start=e.target.closest("[data-start-chat]");if(start)startChat(start.dataset.startChat);if(e.target.closest("#new-chat,#top-new-chat,#empty-new-chat"))openNewChat();if(e.target.closest("#top-profile")||e.target.closest("#profile-mini")){switchPanel("settings");return}const profileAction=e.target.closest("[data-profile-action]");if(profileAction){if(profileAction.dataset.profileAction==="search"){const dlg=$("#global-search-modal");if(dlg&&!dlg.open)dlg.showModal();$("#global-search-input").value="";$("#global-search-results").innerHTML="<p>Введи имя, @ник или сообщение</p>";$("#global-search-input").focus()}else openNewChat();return}if(e.target.closest("#edit-profile-focus"))$("#settings-name")?.focus();const setting=e.target.closest("[data-profile-setting]");if(setting){settingsSection=setting.dataset.profileSetting;renderSettings()}if(e.target.closest("#back-settings")){settingsSection="home";renderSettings()}if(e.target.closest("#back-to-chats")){switchPanel("chats");return}if(e.target.closest("#remove-avatar"))removeAvatar();if(e.target.closest("#export-data"))exportUserData();if(e.target.closest("#clear-site-cache")){if("caches" in window)caches.keys().then(keys=>Promise.all(keys.map(k=>caches.delete(k)))).then(()=>toast("Кэш сайта очищен"));else toast("В браузере нет доступного кэша")}if(e.target.closest("#logout-all-devices")&&confirm("Завершить все сеансы MUSIO, включая этот?"))db.auth.signOut({scope:"global"}).then(()=>{user=null;profile=null;profileSettings={};updateGuest();returnToLanding();toast("Все сеансы завершены")}).catch(err=>toast(err.message));const pref=e.target.closest("[data-pref]");if(pref){const key=pref.dataset.pref;let val=!profileSettings[key];if(key==="notifications_enabled"&&val&&"Notification" in window&&Notification.permission==="default"){const permission=await Notification.requestPermission();if(permission!=="granted")val=false}persistProfileSettings({[key]:val}).then(ok=>{if(ok)toast("Настройка сохранена")})}const theme=e.target.closest("[data-theme-choice]");if(theme){e.preventDefault();persistProfileSettings({theme:theme.dataset.themeChoice}).then(ok=>{if(ok)toast("Тема изменена и сохранена")});return}if(e.target.closest("#back-to-list"))$("#chat-panel").classList.remove("chat-open");if(e.target.closest("[data-dismiss]")){const dlg=e.target.closest("dialog");if(dlg?.open)dlg.close();}if(e.target.closest("#settings-login"))showAuth();if(e.target.closest("#settings-logout"))signOut()});
async function usernameAuth(action,username,password,display_name=""){
 const response=await fetch(SUPABASE_URL+"/functions/v1/username-auth",{
  method:"POST",
  headers:{"Content-Type":"application/json","apikey":SUPABASE_KEY,"Authorization":"Bearer "+SUPABASE_KEY},
  body:JSON.stringify({action,username,password,display_name})
 });
 let result={};try{result=await response.json()}catch{}
 if(!response.ok||result.error)throw new Error(result.error||"Не удалось выполнить запрос.");
 return result;
}
async function authSubmit(e){
 e.preventDefault();
 const button=$("#auth-submit"),note=$("#auth-note");
 const username=$("#username").value.trim().toLowerCase(),password=$("#password").value;
 const display_name=$("#display-name").value.trim();
 if(registerMode&&!display_name){note.textContent="Укажи отображаемое имя.";$("#display-name").focus();return}
 button.disabled=true;note.textContent=registerMode?"Создаём аккаунт…":"Выполняем вход…";note.classList.add("loading");
 try{
  if(registerMode){
   await usernameAuth("signup",username,password,display_name);
  }
  const result=await usernameAuth("login",username,password);
  if(!result.session)throw new Error("Сервер не вернул сессию. Попробуй войти ещё раз.");
  const {data,error}=await db.auth.setSession(result.session);
  if(error)throw error;
  if(!data.user)throw new Error("Не удалось открыть аккаунт.");
  await startSession(data.user);
  $("#auth-modal").close();
  toast(registerMode?"Аккаунт MUSIO создан!":"С возвращением!");
 }catch(error){
  note.textContent=error?.message||"Не удалось выполнить вход.";
 }finally{
  button.disabled=false;note.classList.remove("loading");
 }
}
$("#auth-form").addEventListener("submit",authSubmit);
$("#verification-code").addEventListener("input",e=>{e.target.value=e.target.value.replace(/\D/g,"").slice(0,6)});
$("#verification-code").addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.value.length===6){e.preventDefault();$("#auth-form").requestSubmit()}});
$("#auth-switch").addEventListener("click",()=>showAuth(!registerMode));
$("#resend-code").addEventListener("click",resendVerificationCode);
document.addEventListener("change",e=>{if(e.target.id==="avatar-upload")uploadAvatar(e.target.files?.[0]);if(e.target.id==="chat-file-input"){const files=[...(e.target.files||[])];const kind=e.target.dataset.kind;e.target.value="";files.forEach(file=>uploadChatMedia(file,kind==="photo"?"image":kind==="video"?"video":null))}if(e.target.id==="privacy-visibility")persistProfileSettings({profile_visibility:e.target.value}).then(ok=>{if(ok)toast("Видимость профиля обновлена")})});
$("#chat-search").addEventListener("input",renderChatList);
let globalSearchTimer=null;
async function runGlobalSearch(){
 const q=$("#global-search-input").value.trim(),box=$("#global-search-results");
 if(q.length<2){box.innerHTML='<p>Введи хотя бы 2 символа для поиска чатов и людей</p>';return}
 box.innerHTML='<p>Ищем…</p>';
 const term=q.toLowerCase(),chats=conversationCache.filter(c=>((c.title||"")+" "+(c.other?.display_name||"")+" "+(c.other?.username||"")+" "+(c.members||[]).map(p=>(p.display_name||"")+" "+(p.username||"")).join(" ")+" "+(c.last?.body||"")).toLowerCase().includes(term));
 let people=[];
 if(user){try{const safe=q.replace(/[,%()]/g," ");const {data,error}=await db.from("profiles").select("id,username,display_name,avatar_url").or("username.ilike.%"+safe+"%,display_name.ilike.%"+safe+"%").eq("profile_visibility","everyone").neq("id",user.id).limit(15);if(!error)people=data||[]}catch(err){console.warn("Global search:",err)}}
 const chatHtml=chats.map(c=>'<button class="modal-person" data-open-chat="'+esc(c.id)+'">'+avatar(c.other,true)+'<span class="person-copy"><b>'+esc(c.other?.display_name||"Диалог")+'</b><small>'+(c.last?esc(c.last.body):"Нет сообщений")+'</small></span><span>›</span></button>').join("");
 const peopleHtml=people.map(p=>'<button class="modal-person" data-start-chat="'+esc(p.id)+'">'+avatar(p,true)+'<span class="person-copy"><b>'+esc(p.display_name||p.username)+'</b><small>@'+esc(p.username)+'</small></span>undefined').join("");
 box.innerHTML=(chats.length?'<div class="search-result-label">ДИАЛОГИ</div>'+chatHtml:"")+(people.length?'<div class="search-result-label">ЛЮДИ</div>'+peopleHtml:"")||'<p>Ничего не найдено. Проверь имя или @ник.</p>';
}
$("#global-search-input").addEventListener("input",()=>{clearTimeout(globalSearchTimer);globalSearchTimer=setTimeout(runGlobalSearch,220)});
$("#global-search-submit").addEventListener("click",runGlobalSearch);
$("#global-search-input").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();runGlobalSearch()}});


$("#people-search").addEventListener("input",e=>{clearTimeout(peopleTimer);const q=e.target.value;peopleTimer=setTimeout(()=>searchPeople(q,"#people-results"),280)});
$("#new-chat-search").addEventListener("input",e=>{clearTimeout(chatTimer);const q=e.target.value;if(q.trim().length<2){$("#new-chat-results").innerHTML='<p>Введите имя или @ник, чтобы найти человека</p>';return}chatTimer=setTimeout(()=>searchPeople(q,"#new-chat-results"),250)});
$("#group-search").addEventListener("input",e=>{clearTimeout(groupSearchTimer);const q=e.target.value;groupSearchTimer=setTimeout(()=>searchGroupPeople(q),250)});$("#managed-group-search").addEventListener("input",e=>{clearTimeout(managedGroupSearchTimer);const q=e.target.value;managedGroupSearchTimer=setTimeout(()=>searchManagedGroupPeople(q),250)});
$("#group-create-form").addEventListener("submit",createGroup);
document.addEventListener("submit",e=>{if(e.target.id==="composer")sendMessage(e);if(e.target.id==="saved-composer")saveFavoriteNote(e);if(e.target.id==="settings-form")saveSettings(e)});
document.addEventListener("keydown",e=>{if(e.target.id==="message-input"&&e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("#composer").requestSubmit()}});
async function init(){const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(session){try{await startSession(session.user)}catch(e){user=null;profile=null;await db.auth.signOut();updateGuest();returnToLanding();toast(e.message||"Не удалось загрузить профиль")}}else{user=null;profile=null;updateGuest();returnToLanding()}db.auth.onAuthStateChange((event,s)=>{if(event==="SIGNED_OUT"&&!s&&user){user=null;profile=null;conversationCache=[];updateGuest();returnToLanding()}});$("#connection-label").textContent="Готов к работе"}
init().catch(e=>toast(e.message||"Ошибка подключения"));
function enterMessenger(register=false){
  if(!user){$("#landing").hidden=false;$("#messenger-app").hidden=true;$("#mobile-nav").hidden=true;showAuth(register);return}
  $("#landing").hidden=true;
  $("#messenger-app").hidden=false;
  $("#mobile-nav").hidden=false;
  window.scrollTo({top:0,behavior:"instant"});
  if(register&&!user)showAuth(true);
}
function returnToLanding(){
  $("#messenger-app").hidden=true;
  $("#mobile-nav").hidden=true;
  $("#landing").hidden=false;
  $("#chat-panel").classList.remove("chat-open");
  window.scrollTo({top:0,behavior:"smooth"});
}
document.addEventListener("click",e=>{
  if(e.target.closest("[data-enter-app]")){enterMessenger(false)}
  if(e.target.closest("[data-enter-register]"))enterMessenger(true);
  if(e.target.closest("#app-brand")){e.preventDefault();switchPanel("chats")}
});

$("#auth-modal").addEventListener("close",()=>{if(!user)returnToLanding()});
$("#messenger-app").hidden=true;$("#mobile-nav").hidden=true;$("#landing").hidden=false;
window.addEventListener("error",e=>{console.error("MUSIO runtime:",e.message,e.filename,e.lineno);if($("#auth-note")&&$("#auth-modal")?.open)$("#auth-note").textContent="Ошибка интерфейса. Обнови страницу и попробуй снова."});
window.addEventListener("unhandledrejection",e=>{console.error("MUSIO async error:",e.reason);if($("#auth-note")&&$("#auth-modal")?.open)$("#auth-note").textContent=e.reason?.message||"Не удалось завершить действие. Попробуй ещё раз."});

document.addEventListener("click",e=>{
 const filter=e.target.closest("[data-chat-filter]");
 if(filter){activeChatFilter=filter.dataset.chatFilter;document.querySelectorAll("[data-chat-filter]").forEach(b=>b.classList.toggle("active",b===filter));renderChatList()}
 if(e.target.closest("#paper-fab"))openNewChat();
 if(e.target.closest("#global-search-open")||e.target.closest("#mobile-search")){$("#global-search-modal").showModal();$("#global-search-input").value="";$("#global-search-results").innerHTML="<p>Ищите чаты, людей и сообщения</p>";$("#global-search-input").focus()}
 
 
 if(e.target.closest("#group-info-open")){openGroupInfo();return}if(e.target.closest("#group-rename-save")){renameManagedGroup();return}if(e.target.closest("#group-leave")){leaveManagedGroup();return}if(e.target.closest("#group-delete")){deleteManagedGroup();return}const removeManaged=e.target.closest("[data-remove-managed-member]");if(removeManaged){removeManagedGroupMember(removeManaged.dataset.removeManagedMember);return}const addManaged=e.target.closest("[data-add-managed-member]");if(addManaged){addManagedGroupMember(addManaged.dataset.addManagedMember);return}if(e.target.closest("#create-group-action")){$("#new-chat-modal").close();groupSelectedMembers.clear();$("#group-title").value="";$("#group-search").value="";$("#group-people-results").innerHTML='<p>Введи имя или @ник, чтобы добавить участников</p>';renderGroupSelection();$("#group-create-modal").showModal();$("#group-title").focus();return}const removeGroup=e.target.closest("[data-remove-group-member]");if(removeGroup){groupSelectedMembers.delete(removeGroup.dataset.removeGroupMember);renderGroupSelection();if($("#group-search").value.trim().length>=2)searchGroupPeople($("#group-search").value);return}const addGroup=e.target.closest("[data-group-member]");if(addGroup){const id=addGroup.dataset.groupMember;if(groupSelectedMembers.has(id))groupSelectedMembers.delete(id);else{const row=addGroup;const username=row.querySelector("small")?.textContent?.replace(/^@/,"")||"user";const display_name=row.querySelector("b")?.textContent||username;const avatarUrl=row.querySelector("img")?.src||null;groupSelectedMembers.set(id,{id,username,display_name,avatar_url:avatarUrl})}renderGroupSelection();if($("#group-search").value.trim().length>=2)searchGroupPeople($("#group-search").value);return}if(e.target.closest("#open-favorites-action")){$("#new-chat-modal").close();toast("Избранные диалоги отмечены звёздочкой в списке чатов.")}
 
 if(e.target.closest("#attach-file")){$("#attach-menu").hidden=!$("#attach-menu").hidden}const mediaAction=e.target.closest("[data-media-action]");if(mediaAction){const action=mediaAction.dataset.mediaAction;$("#attach-menu").hidden=true;if(action==="voice"||action==="video-note")startMediaRecording(action);else pickChatFile(action)}if(e.target.closest("#media-recording-stop"))stopMediaRecording();if(e.target.closest("#media-recording-cancel"))cancelMediaRecording();
 if(e.target.closest("#emoji-toggle")){$("#paper-sticker-tray").hidden=true;$("#paper-emoji-tray").hidden=!$("#paper-emoji-tray").hidden}
 if(e.target.closest("#sticker-toggle")){$("#paper-emoji-tray").hidden=true;$("#paper-sticker-tray").hidden=!$("#paper-sticker-tray").hidden}
 const pick=e.target.closest("#paper-emoji-tray button,#paper-sticker-tray button");if(pick){const input=$("#message-input");input.value+=pick.textContent;input.focus();$("#paper-emoji-tray").hidden=true;$("#paper-sticker-tray").hidden=true}
});

/* Native dialogs: close on backdrop click; Escape is handled by the browser. */
["#global-search-modal","#new-chat-modal","#auth-modal"].forEach(selector=>{
 const dlg=$(selector);if(!dlg)return;
 dlg.addEventListener("click",event=>{if(event.target===dlg)dlg.close()});
});
