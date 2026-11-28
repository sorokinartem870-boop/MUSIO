/* MUSIO Messenger */
const SUPABASE_URL="https://nfnmcmgfvwvdflnjbsko.supabase.co",SUPABASE_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5mbm1jbWdmdnd2ZGZsbmpic2tvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4NDkwODEsImV4cCI6MjExMTQyNTA4MX0.0lx7Afa3Qc50pMBJQzqiICaJyasPUNQ0413OQGMA2sw";
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY),$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
let user=null,profile=null,activeConversation=null,activeChannel=null,syncChannel=null,conversationCache=[],peopleTimer=null,chatTimer=null,registerMode=false,pendingVerificationEmail="",resendCooldownUntil=0,resendCooldownTimer=null;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(s){const n=$("#toast");n.textContent=s;n.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>n.classList.remove("show"),3000)}
function avatar(p,small=false){const url=p?.avatar_url,letter=(p?.display_name||p?.username||"?").trim()[0]?.toUpperCase()||"?";return '<div class="avatar '+(small?"avatar-small":"")+'">'+(url?'<img src="'+esc(url)+'" alt="">':esc(letter))+'</div>'}
function timeLabel(v){if(!v)return"";const d=new Date(v);return d.toDateString()===new Date().toDateString()?d.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}):d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"})}
function showAuth(reg=false){if(!user){$("#messenger-app").hidden=true;$("#mobile-nav").hidden=true;$("#landing").hidden=false}if(pendingVerificationEmail){registerMode=true;$("#auth-heading").textContent="Подтверди email";$("#auth-description").textContent="Мы отправили шестизначный код на "+pendingVerificationEmail+". Введи его ниже, чтобы открыть чаты." ;$("#email-field").hidden=true;$("#password-field").hidden=true;$("#email").disabled=true;$("#password").disabled=true;$("#email").required=false;$("#password").required=false;$("#register-fields").hidden=true;$("#verification-fields").hidden=false;$("#resend-code").hidden=false;$("#auth-switch").hidden=true;$("#auth-submit").textContent="Подтвердить и открыть чаты"}else{registerMode=reg;$("#auth-heading").textContent=reg?"Создать аккаунт":"С возвращением";$("#auth-description").textContent=reg?"Зарегистрируйся, чтобы начать общение.":"Войди, чтобы продолжить общение." ;$("#email-field").hidden=false;$("#password-field").hidden=false;$("#email").disabled=false;$("#password").disabled=false;$("#email").required=true;$("#password").required=true;$("#register-fields").hidden=!reg;$("#verification-fields").hidden=true;$("#resend-code").hidden=true;$("#auth-switch").hidden=false;$("#auth-submit").textContent=reg?"Зарегистрироваться":"Войти";$("#auth-switch").textContent=reg?"Уже есть аккаунт? Войти":"Нет аккаунта? Зарегистрироваться"}$("#auth-note").textContent="";$("#auth-modal").showModal()}
function switchPanel(p){if(!user){$("#messenger-app").hidden=true;$("#mobile-nav").hidden=true;$("#landing").hidden=false;showAuth(false);return}const panels={chats:"#chat-panel",contacts:"#contacts-panel",settings:"#settings-panel"};Object.entries(panels).forEach(([name,selector])=>{const el=$(selector);if(el)el.hidden=name!==p});$("[data-panel]").forEach(b=>b.classList.toggle("active",b.dataset.panel===p));const title=$("#page-title");if(title)title.textContent=p==="chats"?"Сообщения":p==="contacts"?"Контакты":"Настройки";if(p==="settings")renderSettings()}
function renderSelf(){const p=profile||{};$("#profile-mini").innerHTML=avatar(p,true)+'<div class="profile-mini-copy"><b>'+esc(p.display_name||"Пользователь")+'</b><small>@'+esc(p.username||"user")+'</small></div><button id="profile-menu" class="icon-btn" aria-label="Профиль">⋯</button>';$("#top-auth").textContent="Выйти"}
function updateGuest(){$("#profile-mini").innerHTML='<div class="avatar avatar-small">?</div><div class="profile-mini-copy"><b>Гость</b><small>Войди, чтобы общаться</small></div>';$("#top-auth").textContent="Войти"}
async function authSubmit(e){
 e.preventDefault();
 const submit=$("#auth-submit"),note=$("#auth-note");
 submit.disabled=true;note.classList.add("loading");
 try{
  if(pendingVerificationEmail){
   const token=$("#verification-code").value.trim();
   if(!/^\d{6}$/.test(token))throw Error("Введи шестизначный код из письма.");
   note.textContent="Проверяем код…";
   const {data,error}=await db.auth.verifyOtp({email:pendingVerificationEmail,token,type:"email"});
   if(error)throw error;
   if(!data.user)throw Error("Код принят, но профиль не получен. Попробуй войти.");
   await startSession(data.user);
   $("#auth-modal").close();toast("Email подтверждён. Добро пожаловать в MUSIO!");
   return;
  }
  const email=$("#email").value.trim(),password=$("#password").value;
  if(registerMode){
   const username=$("#username").value.trim().toLowerCase(),display_name=$("#display-name").value.trim();
   if(!/^[a-z0-9_]{3,24}$/.test(username))throw Error("Имя пользователя: 3–24 символа, латиница, цифры и _");
   note.textContent="Создаём аккаунт и отправляем код…";
   const {data,error}=await db.auth.signUp({email,password,options:{data:{username,display_name:display_name||username}}});
   if(error)throw error;
   if(data.session&&data.user){await startSession(data.user);$("#auth-modal").close();toast("Добро пожаловать в MUSIO");return}
   pendingVerificationEmail=email;
   $("#email-field").hidden=true;$("#password-field").hidden=true;$("#register-fields").hidden=true;
   $("#verification-fields").hidden=false;$("#resend-code").hidden=false;$("#auth-switch").hidden=true;
   $("#auth-heading").textContent="Подтверди email";
   $("#auth-description").textContent="Мы отправили шестизначный код на "+email+". Введи его ниже, чтобы открыть чаты.";
   $("#auth-submit").textContent="Подтвердить и открыть чаты";
   $("#verification-code").value="";
   note.textContent="Код отправлен. Проверь входящие и папку «Спам».";
   $("#verification-code").focus({preventScroll:true});
   return;
  }
  note.textContent="Выполняем вход…";
  const {data,error}=await db.auth.signInWithPassword({email,password});
  if(error)throw error;
  await startSession(data.user);
  $("#auth-modal").close();toast("Добро пожаловать в MUSIO");
 }catch(err){console.error("MUSIO auth:",err);note.textContent=err?.message||"Не удалось выполнить действие. Попробуй ещё раз."}
 finally{submit.disabled=false;note.classList.remove("loading")}
}
function updateResendCooldown(){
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
async function startSession(u){const {data,error}=await db.from("profiles").select("*").eq("id",u.id).maybeSingle();if(error)throw error;let nextProfile=data;if(!nextProfile){const uname=(u.user_metadata?.username||u.email.split("@")[0]).toLowerCase().replace(/[^a-z0-9_]/g,"_").slice(0,24);const ins=await db.from("profiles").insert({id:u.id,username:uname,display_name:u.user_metadata?.display_name||uname}).select().single();if(ins.error)throw ins.error;nextProfile=ins.data}user=u;profile=nextProfile;renderSelf();$("#connection-label").textContent="В сети";$(".connection")?.classList.add("online");await loadConversations();setupRealtimeSync();switchPanel("chats");enterMessenger(false)}
function setupRealtimeSync(){if(syncChannel)db.removeChannel(syncChannel);syncChannel=db.channel("user-sync:"+user.id).on("postgres_changes",{event:"INSERT",schema:"public",table:"messages"},payload=>{if(conversationCache.some(c=>c.id===payload.new.conversation_id)){if(activeConversation?.id===payload.new.conversation_id)appendMessage(payload.new);loadConversations().catch(e=>console.warn("Chat sync:",e.message))}}).on("postgres_changes",{event:"INSERT",schema:"public",table:"conversation_members",filter:"user_id=eq."+user.id},()=>loadConversations().catch(e=>console.warn("Membership sync:",e.message))).subscribe()}
async function signOut(){if(syncChannel){await db.removeChannel(syncChannel);syncChannel=null}if(activeChannel)await db.removeChannel(activeChannel);activeChannel=null;await db.auth.signOut();user=null;profile=null;conversationCache=[];activeConversation=null;updateGuest();$("#chat-list").innerHTML='<div class="welcome-empty"><span>✦</span><b>Войди, чтобы увидеть диалоги</b></div>';renderEmptyConversation();$("#connection-label").textContent="Не подключено";$(".connection").classList.remove("online");returnToLanding();toast("Ты вышел из аккаунта")}
function renderEmptyConversation(){$("#conversation").innerHTML='<div class="conversation-empty"><div class="empty-art">m.</div><h2>Твои разговоры — в одном месте</h2><p>Выбери диалог слева или начни новый, чтобы написать кому-нибудь.</p><button class="primary-btn" id="empty-new-chat">＋ Начать общение</button></div>';$("#chat-panel").classList.remove("chat-open")}
async function loadConversations(){if(!user)return;const {data:members,error}=await db.from("conversation_members").select("conversation_id,last_read_at").eq("user_id",user.id);if(error)throw error;const ids=(members||[]).map(x=>x.conversation_id);if(!ids.length){conversationCache=[];renderChatList();return}const {data:convs,error:e}=await db.from("conversations").select("*").in("id",ids).order("updated_at",{ascending:false});if(e)throw e;const {data:allMembers,error:me}=await db.from("conversation_members").select("conversation_id,user_id").in("conversation_id",ids);if(me)throw me;const otherIds=[...new Set((allMembers||[]).filter(x=>x.user_id!==user.id).map(x=>x.user_id))];const {data:profiles,error:pe}=otherIds.length?await db.from("profiles").select("id,username,display_name,avatar_url").in("id",otherIds):{data:[],error:null};if(pe)throw pe;const {data:msgs,error:msgErr}=await db.from("messages").select("conversation_id,body,sender_id,created_at").in("conversation_id",ids).order("created_at",{ascending:false}).limit(150);if(msgErr)throw msgErr;conversationCache=(convs||[]).map(c=>({ ...c,other:(profiles||[]).find(p=>p.id===(allMembers||[]).find(m=>m.conversation_id===c.id&&m.user_id!==user.id)?.user_id),last:(msgs||[]).find(m=>m.conversation_id===c.id)}));renderChatList()}
function renderChatList(){const q=$("#chat-search").value.toLowerCase(),list=conversationCache.filter(c=>(c.other?.display_name+" "+c.other?.username+" "+(c.last?.body||"")).toLowerCase().includes(q));$("#chat-total").textContent=conversationCache.length+" чатов";$("#chat-list").innerHTML=list.length?list.map(c=>'<button class="chat-item '+(activeConversation?.id===c.id?"active":"")+'" data-open-chat="'+c.id+'">'+avatar(c.other,true)+'<span class="chat-item-copy"><span class="chat-item-top"><b>'+esc(c.other?.display_name||"Диалог")+'</b><time>'+timeLabel(c.last?.created_at)+'</time></span><small class="chat-preview">'+(c.last?(c.last.sender_id===user.id?"Вы: ":"")+esc(c.last.body):"Начните переписку")+'</small></span></button>').join(""):'<div class="welcome-empty"><span>✦</span><b>Пока нет диалогов</b><small>Начни новый разговор</small></div>'}
async function openConversation(id){const c=conversationCache.find(x=>x.id===id);if(!c)return;activeConversation=c;if(activeChannel){await db.removeChannel(activeChannel);activeChannel=null}$("#conversation").innerHTML='<header class="conversation-head">'+avatar(c.other,true)+'<div class="user-info"><b>'+esc(c.other?.display_name||"Диалог")+'</b><small>@'+esc(c.other?.username||"")+'</small></div><button class="icon-btn" id="back-to-list" aria-label="Назад">←</button></header><div class="messages" id="messages"><div class="welcome-empty">Загружаем сообщения…</div></div><form class="composer" id="composer"><textarea id="message-input" rows="1" maxlength="4000" placeholder="Написать сообщение…" aria-label="Сообщение"></textarea><button class="send-btn" aria-label="Отправить">➤</button></form>';$("#chat-panel").classList.add("chat-open");renderChatList();await loadMessages(id);activeChannel=db.channel("messages:"+id).on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:"conversation_id=eq."+id},payload=>{if(activeConversation?.id===id)appendMessage(payload.new)}).subscribe();$("#message-input").focus()}
async function loadMessages(id){const {data,error}=await db.from("messages").select("id,conversation_id,sender_id,body,created_at").eq("conversation_id",id).is("deleted_at",null).order("created_at",{ascending:true}).limit(300);if(error){toast(error.message);return}const box=$("#messages");box.innerHTML=(data||[]).map(messageHtml).join("")||'<div class="welcome-empty"><b>Это начало вашей истории</b><small>Отправь первое сообщение</small></div>';box.scrollTop=box.scrollHeight}
function messageHtml(m){return '<article class="message '+(m.sender_id===user.id?"mine":"")+'" data-message="'+m.id+'"><p>'+esc(m.body)+'</p><time>'+timeLabel(m.created_at)+'</time></article>'}
function appendMessage(m){if($("#messages [data-message='"+m.id+"']"))return;const box=$("#messages");if(!box)return;box.querySelector(".welcome-empty")?.remove();box.insertAdjacentHTML("beforeend",messageHtml(m));box.scrollTop=box.scrollHeight;const c=conversationCache.find(x=>x.id===m.conversation_id);if(c){c.last=m;renderChatList()}}
async function sendMessage(e){e.preventDefault();const input=$("#message-input"),body=input.value.trim();if(!body||!activeConversation)return;const btn=$("#composer button");btn.disabled=true;const {data,error}=await db.from("messages").insert({conversation_id:activeConversation.id,sender_id:user.id,body}).select().single();btn.disabled=false;if(error){toast("Не отправлено: "+error.message);return}input.value="";appendMessage(data);await loadConversations()}
async function searchPeople(q,target){if(!user){showAuth();return}if(q.trim().length<2){$(target).innerHTML='<div class="hint-card">Введи хотя бы 2 символа.</div>';return}const term=q.trim().replace(/[,%()]/g," ");const {data,error}=await db.from("profiles").select("id,username,display_name,avatar_url").or("username.ilike.%"+term+"%,display_name.ilike.%"+term+"%").neq("id",user.id).limit(20);if(error){$(target).innerHTML='<div class="hint-card">Не удалось найти пользователей.</div>';return}$(target).innerHTML=data.length?data.map(p=>personHtml(p,target==="#new-chat-results")).join(""):'<div class="hint-card">Пользователи не найдены.</div>'}
function personHtml(p,modal){return modal?'<button type="button" class="modal-person" data-start-chat="'+p.id+'">'+avatar(p,true)+'<span class="person-copy"><b>'+esc(p.display_name||p.username)+'</b><small>@'+esc(p.username)+'</small></span><span>↗</span></button>':'<article class="person-card">'+avatar(p)+'<span class="person-copy"><b>'+esc(p.display_name||p.username)+'</b><small>@'+esc(p.username)+'</small></span><button class="primary-btn" data-start-chat="'+p.id+'">Написать</button></article>'}
async function startChat(other){if(!user){showAuth(false);return}try{const {data,error}=await db.rpc("create_direct_conversation",{other_user:other});if(error)throw error;$("#new-chat-modal").close();await loadConversations();switchPanel("chats");await openConversation(data)}catch(e){toast(e.message||"Не удалось создать чат")}}
function openNewChat(){if(!user){showAuth(false);return}$("#new-chat-search").value="";$("#new-chat-results").innerHTML='<div class="hint-card">Введи имя или username.</div>';$("#new-chat-modal").showModal();$("#new-chat-search").focus()}
function renderSettings(){if(!user){$("#settings-card").innerHTML='<p>Войди в аккаунт, чтобы изменить профиль.</p><button class="primary-btn" id="settings-login">Войти</button>';return}$("#settings-card").innerHTML='<form class="settings-form" id="settings-form"><label>Отображаемое имя<input id="settings-name" maxlength="40" value="'+esc(profile.display_name||"")+'"></label><label>Username<input id="settings-username" maxlength="24" value="'+esc(profile.username||"")+'"></label><button class="primary-btn">Сохранить профиль</button></form><button class="text-btn" id="settings-logout">Выйти из аккаунта</button>'}
async function saveSettings(e){e.preventDefault();const username=$("#settings-username").value.trim().toLowerCase();if(!/^[a-z0-9_]{3,24}$/.test(username)){toast("Username: латиница, цифры и _ (3–24 символа)");return}const {data,error}=await db.from("profiles").update({display_name:$("#settings-name").value.trim()||username,username}).eq("id",user.id).select().single();if(error){toast(error.message);return}profile=data;renderSelf();renderSettings();toast("Профиль обновлён")}
document.addEventListener("click",e=>{const panel=e.target.closest("[data-panel]");if(panel)switchPanel(panel.dataset.panel);const open=e.target.closest("[data-open-chat]");if(open)openConversation(open.dataset.openChat);const start=e.target.closest("[data-start-chat]");if(start)startChat(start.dataset.startChat);if(e.target.closest("#new-chat,#top-new-chat,#empty-new-chat"))openNewChat();if(e.target.closest("#top-auth"))user?signOut():showAuth();if(e.target.closest("#profile-menu"))switchPanel("settings");if(e.target.closest("#back-to-list"))$("#chat-panel").classList.remove("chat-open");if(e.target.closest("[data-dismiss]"))e.target.closest("dialog").close();if(e.target.closest("#settings-login"))showAuth();if(e.target.closest("#settings-logout"))signOut()});
$("#auth-form").addEventListener("submit",authSubmit);
$("#verification-code").addEventListener("input",e=>{e.target.value=e.target.value.replace(/\D/g,"").slice(0,6)});
$("#verification-code").addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.value.length===6){e.preventDefault();$("#auth-form").requestSubmit()}});$("#auth-switch").addEventListener("click",()=>showAuth(!registerMode));$("#resend-code").addEventListener("click",resendVerificationCode);$("#chat-search").addEventListener("input",renderChatList);$("#people-search").addEventListener("input",e=>{clearTimeout(peopleTimer);const q=e.target.value;peopleTimer=setTimeout(()=>searchPeople(q,"#people-results"),280)});$("#new-chat-search").addEventListener("input",e=>{clearTimeout(chatTimer);const q=e.target.value;chatTimer=setTimeout(()=>searchPeople(q,"#new-chat-results"),250)});document.addEventListener("submit",e=>{if(e.target.id==="composer")sendMessage(e);if(e.target.id==="settings-form")saveSettings(e)});document.addEventListener("keydown",e=>{if(e.target.id==="message-input"&&e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("#composer").requestSubmit()}});
async function init(){const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(session){try{await startSession(session.user)}catch(e){user=null;profile=null;await db.auth.signOut();updateGuest();returnToLanding();toast(e.message||"Не удалось загрузить профиль")}}else{user=null;profile=null;updateGuest();returnToLanding()}db.auth.onAuthStateChange((event,s)=>{if(event==="SIGNED_OUT"&&!s&&user){user=null;profile=null;conversationCache=[];updateGuest();returnToLanding()}});$("#connection-label").textContent="Готов к работе"}
init().catch(e=>toast(e.message||"Ошибка подключения"));
/* Landing-to-messenger navigation */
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
  if(e.target.closest("#back-home,#app-brand")){e.preventDefault();returnToLanding()}
});

$("#auth-modal").addEventListener("close",()=>{if(!user)returnToLanding()});
$("#messenger-app").hidden=true;$("#mobile-nav").hidden=true;$("#landing").hidden=false;
window.addEventListener("error",e=>{console.error("MUSIO runtime:",e.message,e.filename,e.lineno);if($("#auth-note")&&$("#auth-modal")?.open)$("#auth-note").textContent="Ошибка интерфейса. Обнови страницу и попробуй снова."});
window.addEventListener("unhandledrejection",e=>{console.error("MUSIO async error:",e.reason);if($("#auth-note")&&$("#auth-modal")?.open)$("#auth-note").textContent=e.reason?.message||"Не удалось завершить действие. Попробуй ещё раз."});
