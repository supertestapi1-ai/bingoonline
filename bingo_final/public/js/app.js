const socket = io();
const $ = id => document.getElementById(id);
let state = null;
let me = { playerId: localStorage.getItem('bingo_playerId'), roomCode: localStorage.getItem('bingo_roomCode'), isHost: false };
let config = { cardCount:30, maxPlayers:20, numberMin:1, numberMax:75 };
let selectedRange = {min:1,max:75};
let selectedPreviewCard = null;
let isChoosingNewCard = false;
let myCard = null;
// The server decides whether a seat still exists. This limit only stops a very
// old saved session from pulling someone back into a forgotten room.
const SESSION_REJOIN_GRACE_MS = 12 * 60 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
function saveSession(){localStorage.setItem('bingo_playerId',me.playerId||'');localStorage.setItem('bingo_roomCode',me.roomCode||'');localStorage.setItem('bingo_sessionSeenAt',String(Date.now()));}
function clearSession(){localStorage.removeItem('bingo_playerId');localStorage.removeItem('bingo_roomCode');localStorage.removeItem('bingo_sessionSeenAt');}
// Every button goes through here, so it always gets an answer: a reply, a
// timeout, or "reconnecting". Nothing is queued and silently lost while offline.
function request(event,payload,cb){
  if(!socket.connected)return cb({ok:false,offline:true,error:'กำลังเชื่อมต่อใหม่ กรุณารอสักครู่'});
  socket.timeout(REQUEST_TIMEOUT_MS).emit(event,payload,(err,res)=>cb(err?{ok:false,timedOut:true,error:'เซิร์ฟเวอร์ตอบช้า กรุณาลองใหม่'}:res));
}
function showConnBanner(on){$('conn-banner').classList.toggle('hidden',!on);}
function goHome(msg,type='error'){clearSession();state=null;myCard=null;isChoosingNewCard=false;me={playerId:null,roomCode:null,isHost:false};showConnBanner(false);$('modal-bingo').classList.add('hidden');$('modal-preview').classList.add('hidden');screen('screen-home');if(msg)toast(msg,type);}


const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2,'0');
const totalNumbers = () => selectedRange.max-selectedRange.min+1;
function toast(msg,type=''){ const t=$('toast'); t.textContent=msg; t.className=`toast ${type}`; clearTimeout(toast.timer); toast.timer=setTimeout(()=>t.classList.add('hidden'),3000); }
function screen(id){ const wasActive=$(id)?.classList.contains('active'); document.querySelectorAll('.screen').forEach(x=>x.classList.remove('active')); $(id).classList.add('active'); if(!wasActive) window.scrollTo({top:0,behavior:'smooth'}); }
function requireName(input,label){ const v=input.value.trim(); if(!v){ input.focus(); toast(`กรุณากรอก${label}`,'error'); input.classList.add('shake'); setTimeout(()=>input.classList.remove('shake'),350); return null; } return v; }

$('btn-go-create').onclick=()=>screen('screen-create');
$('btn-go-join').onclick=()=>screen('screen-join');
$('btn-back-1').onclick=()=>screen('screen-home');
$('btn-back-2').onclick=()=>screen('screen-home');
$('btn-pick-back').onclick=()=>screen('screen-lobby');
$('btn-close-preview').onclick=()=>$('modal-preview').classList.add('hidden');
$('btn-close-bingo').onclick=()=>$('modal-bingo').classList.add('hidden');
$('btn-close-bingo-2').onclick=()=>$('modal-bingo').classList.add('hidden');

function chips(id, fn){ document.querySelectorAll(`#${id} .chip`).forEach(b=>b.onclick=()=>{document.querySelectorAll(`#${id} .chip`).forEach(x=>x.classList.remove('active'));b.classList.add('active');fn(+b.dataset.value);}); }
chips('chip-cardcount',v=>config.cardCount=v); chips('chip-maxplayers',v=>config.maxPlayers=v);
document.querySelectorAll('#chip-range .range-card').forEach(b=>b.onclick=()=>{document.querySelectorAll('#chip-range .range-card').forEach(x=>x.classList.remove('active'));b.classList.add('active');const custom=b.dataset.custom==='1';$('range-custom-inputs').classList.toggle('hidden',!custom);if(!custom)selectedRange={min:+b.dataset.min,max:+b.dataset.max};updateRangePreview();});
$('input-range-min').oninput=updateCustomRange;$('input-range-max').oninput=updateCustomRange;
function updateCustomRange(){selectedRange={min:+$('input-range-min').value,max:+$('input-range-max').value};updateRangePreview();}
function updateRangePreview(){const valid=Number.isInteger(selectedRange.min)&&Number.isInteger(selectedRange.max)&&selectedRange.min>=1&&selectedRange.max>=selectedRange.min&&totalNumbers()>=25&&selectedRange.max<=999;$('create-range-preview').textContent=valid?`${selectedRange.min} – ${selectedRange.max}`:'ไม่ถูกต้อง';$('create-range-count').textContent=valid?totalNumbers():'—';}
updateRangePreview();

$('btn-create-room').onclick=()=>{
  const hostName=requireName($('input-host-name'),'ชื่อของคุณ'); if(!hostName)return;
  const min=selectedRange.min,max=selectedRange.max;
  if(!Number.isInteger(min)||!Number.isInteger(max)||min<1||max<min||max>999||max-min+1<25)return toast('ช่วงเลขต้องมีอย่างน้อย 25 ตัว และไม่เกิน 999','error');
  const btn=$('btn-create-room');btn.disabled=true;btn.classList.add('loading');
  request('create_room',{hostName,config:{...config,numberMin:min,numberMax:max}},res=>{
    btn.disabled=false;btn.classList.remove('loading');
    if(!res?.ok)return toast(res?.error||'สร้างห้องไม่สำเร็จ','error');
    me={playerId:res.playerId,roomCode:res.roomCode,isHost:true};saveSession();
    toast(`สร้างห้อง ${res.roomCode} สำเร็จ`,'success');
    setTimeout(()=>screen('screen-lobby'),80);
  });
};
$('btn-join-room').onclick=()=>{
  const code=$('input-room-code').value.trim().toUpperCase(); if(!code)return toast('กรุณาใส่รหัสห้อง','error');
  const name=requireName($('input-player-name'),'ชื่อของคุณ'); if(!name)return;
  const btn=$('btn-join-room');btn.disabled=true;
  request('join_room',{roomCode:code,playerName:name},res=>{
  btn.disabled=false;
  if(!res?.ok)return toast(res?.error||'เข้าห้องไม่สำเร็จ','error');
  if(res.resumed){me={playerId:res.playerId,roomCode:res.roomCode,isHost:false};resumeRoom(res);toast('ยินดีต้อนรับกลับ เล่นต่อได้เลย','success');return;}
  myCard=null;
  me={playerId:res.playerId,roomCode:res.roomCode,isHost:false};
  saveSession();
  toast('เข้าห้องสำเร็จ','success');
  // A brand-new player joining while the previous game is on the results
  // screen must go straight to card selection. Do not send them through the
  // lobby first, otherwise the delayed lobby navigation can overwrite the
  // card-picking screen until another room update happens.
  if(res.joiningAfterGame){
    isChoosingNewCard=true;
    selectedPreviewCard=null;
    if(state){ renderCardGrid(); }
    screen('screen-pick');
  }else{
    setTimeout(()=>screen('screen-lobby'),80);
  }
});
};
$('input-room-code').oninput=e=>e.target.value=e.target.value.toUpperCase();

function resumeRoom(res){
  me.isHost=!!res.isHost;state=res.state;myCard=res.myCard||null;saveSession();showConnBanner(false);
  const mine=state.players.find(p=>p.playerId===me.playerId);
  isChoosingNewCard=state.gameStatus==='ended'&&state.playAgainChoices?.[me.playerId]==='new'&&!mine?.selectedCardId;
  if(state.gameStatus==='lobby'&&!document.querySelector('#screen-pick.active'))screen('screen-lobby');
  renderAll();
  if(document.querySelector('#screen-pick.active'))renderCardGrid();
}
let rejoining=false;
function rejoin(){
  if(rejoining||!socket.connected||!me.playerId||!me.roomCode)return;
  rejoining=true;const playerId=me.playerId;
  request('rejoin_room',{roomCode:me.roomCode,playerId},res=>{
    rejoining=false;
    if(me.playerId!==playerId)return;
    if(res?.ok)return resumeRoom(res);
    // No answer is not a rejection: keep the session and try again.
    if(res?.timedOut||res?.offline){if(socket.connected)rejoin();return;}
    goHome('กลับเข้าห้องเดิมไม่ได้ ห้องถูกปิดหรือคุณไม่ได้อยู่ในห้องแล้ว');
  });
}
socket.on('connect',()=>{
  if(!me.playerId||!me.roomCode){showConnBanner(false);return;}
  const seen=Number(localStorage.getItem('bingo_sessionSeenAt')||0);
  // The time limit applies only to a freshly opened page, never to a running game.
  if(!state&&Date.now()-seen>SESSION_REJOIN_GRACE_MS){clearSession();me={playerId:null,roomCode:null,isHost:false};return;}
  rejoin();
});
socket.on('disconnect',reason=>{if(me.playerId)showConnBanner(true);if(reason==='io server disconnect')socket.connect();});
// Phones suspend the page when the screen locks or the user switches app, and the
// socket can look connected while it is dead. Check it as soon as the page returns.
let checking=false;
function checkConnection(){
  if(!me.playerId||document.visibilityState==='hidden')return;
  if(!socket.connected){socket.connect();return;}
  if(checking)return;checking=true;
  socket.timeout(4000).emit('sync_room',{},(err,res)=>{
    checking=false;
    if(!me.playerId)return;
    if(err){if(socket.connected)socket.disconnect();socket.connect();return;}
    if(res?.ok&&res.playerId===me.playerId)resumeRoom(res);else rejoin();
  });
}
document.addEventListener('visibilitychange',checkConnection);
window.addEventListener('pageshow',e=>{if(e.persisted)checkConnection();});
window.addEventListener('online',checkConnection);
socket.on('connect_error',()=>{if(me.playerId)showConnBanner(true);else toast('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่','error');});
socket.on('room_state',s=>{state=s;if(me.playerId)localStorage.setItem('bingo_sessionSeenAt',String(Date.now()));renderAll();if(document.querySelector('#screen-pick.active'))renderCardGrid();});
socket.on('are_you_there',cb=>cb());
socket.on('player_progress',info=>{const p=state?.players.find(x=>x.playerId===info.playerId);if(!p)return;p.markedCount=info.markedCount;renderHostPlayers();});
socket.on('game_started',()=>{isChoosingNewCard=false;$('modal-preview').classList.add('hidden');toast('เกมเริ่มแล้ว! 🎱','success');screen('screen-game');loadMyCard();});
socket.on('number_drawn',info=>{if(state){state.currentNumber=info.number;state.calledNumbers=info.calledNumbers;}renderCurrent();renderCalledHistory();renderNumberBoard();renderMyCard();});
socket.on('host_disconnected',()=>toast('Host หลุดการเชื่อมต่อชั่วคราว','error'));
socket.on('post_game_reset_pending',info=>{toast(info?.message||'ผู้เล่นชุดเดิมออกจากห้องหมดแล้ว ระบบกำลังเตรียมห้องสำหรับชุดใหม่','success');});
socket.on('kicked',msg=>goHome(msg?.message||'คุณถูก Host นำออกจากห้อง'));
socket.on('room_closed',msg=>goHome(msg?.message||'Host ปิดห้องแล้ว'));
socket.on('bingo',info=>{renderWinners(state);openBingo(info);});
socket.on('game_ended',info=>{isChoosingNewCard=false;renderResults(info.winners||[]);screen('screen-results');});
socket.on('game_reset',()=>{isChoosingNewCard=false;$('modal-bingo').classList.add('hidden');toast('พร้อมสำหรับรอบใหม่แล้ว 🎉','success');screen('screen-lobby');renderAll();});
socket.on('start_new_card_selection',()=>{isChoosingNewCard=true;selectedPreviewCard=null;if(state)renderCardGrid();screen('screen-pick');toast('รับบัตรใหม่แล้ว 🎟️ เลือกบัตรใหม่ได้เลย','success');});
socket.on('play_again_progress',info=>{
 if($('play-again-status'))$('play-again-status').textContent=`เลือกแล้ว ${info.chosen}/${info.total} คน — รอคนอื่น…`;
 renderNextRoundControls();
});

function renderAll(){
 $('my-bingo-card')?.classList.toggle('hidden', !!me.isHost);document.body.classList.toggle('host-mode',!!me.isHost);
 if(!state)return;config={...config,...state.config};me.isHost=state.hostId===me.playerId;
 $('lobby-room-code').textContent=state.roomCode;$('game-room-code').textContent=state.roomCode;if($('results-room-code'))$('results-room-code').textContent=state.roomCode;$('game-player-name').textContent=me.isHost?'👑 Host':getMeName();
 const total=state.config.numberMax-state.config.numberMin+1, selected=state.cards.filter(c=>c.status==='selected').length;
 $('stat-players').textContent=`${state.players.length}/${state.config.maxPlayers}`;$('stat-cards').textContent=`${selected}/${state.cards.length}`;$('stat-range').textContent=total;
 $('lobby-config').textContent=`🎱 ${state.config.numberMin}–${state.config.numberMax} • ${state.cards.length} บัตร • สูงสุด ${state.config.maxPlayers} คน`;
 $('lobby-role').textContent=me.isHost?'👑 Host':'🎟️ Player';$('lobby-host-banner').classList.toggle('hidden',state.hostConnected);$('game-host-banner').classList.toggle('hidden',state.hostConnected);
 $('btn-go-pick-card').classList.toggle('hidden',me.isHost||state.gameStatus!=='lobby');
 const nonHosts=state.players.filter(p=>!p.isHost);
 const readyCount=nonHosts.filter(p=>!!p.selectedCardId).length;
 const allReady=nonHosts.length>0 && readyCount===nonHosts.length;
 $('btn-start-game').classList.toggle('hidden',!(me.isHost&&state.gameStatus==='lobby'));
 $('btn-start-game').disabled=!(me.isHost&&state.gameStatus==='lobby'&&allReady);
 $('host-start-hint').classList.toggle('hidden',!(me.isHost&&state.gameStatus==='lobby'));
 if(me.isHost&&state.gameStatus==='lobby') $('host-start-hint').textContent=allReady?`พร้อมเริ่มเกมแล้ว • ผู้เล่นเลือกบัตรครบ ${readyCount}/${nonHosts.length} คน`:`ต้องรอผู้เล่นเลือกบัตรครบ ${readyCount}/${nonHosts.length} คน`;
 $('host-panel').classList.toggle('hidden',!(me.isHost&&state.gameStatus==='playing'));
 $('host-main-board').classList.toggle('hidden',!(me.isHost&&state.gameStatus==='playing'));
 $('host-side-number-section').classList.toggle('hidden',true);
 $('host-kick-hint').classList.toggle('hidden',!me.isHost||state.gameStatus!=='lobby');
 renderLobbyPlayers();renderCurrent();renderCalledHistory();renderNumberBoard();renderWinners(state);renderHostPlayers();
 const mine=state.players.find(p=>p.playerId===me.playerId);$('lobby-my-status').innerHTML=me.isHost?'👑 คุณคือ Host — ไม่ต้องเลือกบัตร':mine?.selectedCardId?`✅ บัตรของคุณ <strong>#${pad(getCardNumber(mine.selectedCardId))}</strong> พร้อมเล่น`:'🎟️ คุณยังไม่ได้เลือกบัตร';
 if(state.gameStatus==='lobby'){const activeId=document.querySelector('.screen.active')?.id;if(activeId==='screen-results'||activeId==='screen-game')screen('screen-lobby');}
 else if(state.gameStatus==='playing'){screen('screen-game');if(!me.isHost&&(mine?.selectedCardId||null)!==(myCard?.cardId||null))loadMyCard();else renderMyCard();}
 else if(state.gameStatus==='ended'){renderResults(state.winners||[]);if(isChoosingNewCard){renderCardGrid();screen('screen-pick');}else{screen('screen-results');}renderNextRoundControls();}
}
function getMeName(){return state?.players.find(p=>p.playerId===me.playerId)?.playerName||'Player';}
function getCardNumber(id){return state?.cards.find(c=>c.cardId===id)?.cardNumber||'?';}
function getNextRoundStatus(){
 // In the post-game screen, offline players have already left/closed the browser
 // and must not block the remaining players or Host.
 const players=(state?.players||[]).filter(p=>!p.isHost && p.connected);
 const choices=state?.playAgainChoices||{};
 const chosen=players.filter(p=>choices[p.playerId]==='new'||choices[p.playerId]==='reuse').length;
 const hasPlayers=players.length>0;
 const allChosen=hasPlayers&&chosen===players.length;
 const allReady=allChosen&&players.every(p=>!!p.selectedCardId);
 return {players,chosen,total:players.length,hasPlayers,allChosen,allReady};
}
function renderLobbyPlayers(){
 const list=$('lobby-player-list');
 list.innerHTML='';
 $('player-online-count').textContent=`${state.players.filter(p=>p.connected).length} ออนไลน์`;
 state.players.forEach(p=>{
   const e=document.createElement('div');
   e.className='player-row';
   const kick=(me.isHost&&!p.isHost)?`<button class="kick-btn" data-kick="${p.playerId}" type="button">เตะ</button>`:'';
   e.innerHTML=`<div class="avatar">${p.isHost?'👑':'🎟️'}</div><div class="player-info"><b>${esc(p.playerName)}</b><small>${p.isHost?'Host':p.selectedCardId?'เลือกบัตรแล้ว':'กำลังเลือกบัตร'}</small></div><span class="online ${p.connected?'on':''}"></span>${kick}`;
   list.appendChild(e);
 });
 list.querySelectorAll('[data-kick]').forEach(btn=>{
   btn.onclick=()=>{
     const p=state.players.find(x=>x.playerId===btn.dataset.kick);
     if(!p)return;
     if(confirm(`ต้องการเตะ "${p.playerName}" ออกจากห้องใช่ไหม?`)){
       request('kick_player',{targetPlayerId:p.playerId},res=>{
         if(!res?.ok)toast(res?.error||'เตะผู้เล่นไม่สำเร็จ','error');
         else toast(`นำ ${p.playerName} ออกจากห้องแล้ว`,'success');
       });
     }
   };
 });
}
$('btn-go-pick-card').onclick=()=>{renderCardGrid();screen('screen-pick');};
$('btn-start-game').onclick=()=>request('start_game',{},res=>{if(!res?.ok)toast(res.error,'error');});

function renderCardGrid(){if(!state)return;const grid=$('card-grid');if(grid.dataset.roomId!==state.roomId||grid.children.length!==state.cards.length){grid.dataset.roomId=state.roomId;grid.innerHTML='';}const mine=state.players.find(p=>p.playerId===me.playerId)?.selectedCardId;const selected=new Set(state.cards.filter(c=>c.status==='selected').map(c=>c.cardId));$('pick-progress').textContent=`${selected.size}/${state.cards.length} ถูกเลือก`;state.cards.forEach((card,i)=>{const isMine=card.cardId===mine;const locked=card.status==='selected'&&!isMine;const sig=isMine?'mine':locked?'locked':'free';const old=grid.children[i];if(old?.dataset.sig===sig)return;const e=document.createElement('button');e.type='button';e.dataset.sig=sig;e.className=`select-card ${locked?'locked':''} ${isMine?'selected':''}`;e.innerHTML=`<div class="select-head"><b>บัตร #${pad(card.cardNumber)}</b><span>${isMine?'✓ ของฉัน':locked?'🔒 ถูกเลือก':'ว่าง'}</span></div><div class="bingo-head mini"><b>B</b><b>I</b><b>N</b><b>G</b><b>O</b></div><div class="bingo-grid card-preview-grid">${(card.numbers||[]).flat().map(n=>`<span>${n}</span>`).join('')}</div><div class="card-foot">${isMine?'✓ เลือกอยู่':locked?'✕ ถูกเลือกแล้ว':'แตะเพื่อดูบัตร'}</div>${locked?'<div class="card-lock-overlay">✕<small>ถูกเลือกแล้ว</small></div>':''}`;if(!locked)e.onclick=()=>openPreview(card);if(old)old.replaceWith(e);else grid.appendChild(e);});}
function openPreview(card){selectedPreviewCard=card;$('preview-title').textContent=`บัตร #${pad(card.cardNumber)}`;$('preview-grid').innerHTML=(card.numbers||[]).flat().map(n=>`<span>${n}</span>`).join('');$('modal-preview').classList.remove('hidden');}
$('btn-select-this-card').onclick=()=>{if(!selectedPreviewCard)return;request('select_card',{cardId:selectedPreviewCard.cardId},res=>{if(!res?.ok)return toast(res.error,'error');$('modal-preview').classList.add('hidden');toast(`เลือกบัตร #${pad(res.card.cardNumber)} แล้ว`,'success');if(isChoosingNewCard){renderCardGrid();$('pick-progress').textContent='✅ เลือกบัตรใหม่แล้ว • รอ Host เริ่มรอบใหม่';screen('screen-pick');}else{renderCardGrid();screen('screen-lobby');}});};

function renderCurrent(){if(!state)return;const total=state.config.numberMax-state.config.numberMin+1;const n=state.currentNumber;const called=(state.calledNumbers||[]).length;const remaining=total-called;$('current-number').textContent=n??'–';$('remaining-label').textContent=remaining;$('called-count').textContent=called;if($('mobile-current-number'))$('mobile-current-number').textContent=n??'–';if($('mobile-called-count'))$('mobile-called-count').textContent=called;if($('mobile-remaining'))$('mobile-remaining').textContent=remaining;}
function renderCalledHistory(){if(!state)return;const h=$('called-history');h.innerHTML='';[...(state.calledNumbers||[])].reverse().slice(0,22).forEach((n,i)=>{const e=document.createElement('span');e.className=`called-ball ${i===0?'latest':''}`;e.textContent=n;h.appendChild(e);});}
function fillNumberBoard(b){if(!b||!state)return;const called=new Set(state.calledNumbers||[]);const min=state.config.numberMin,max=state.config.numberMax,key=`${min}-${max}`;if(b.dataset.range!==key){b.dataset.range=key;b.innerHTML='';for(let n=min;n<=max;n++){const e=document.createElement('span');e.className='number-dot';e.textContent=n;b.appendChild(e);}}[...b.children].forEach((e,i)=>{const n=min+i;e.classList.toggle('called',called.has(n));e.classList.toggle('current',state.currentNumber===n);});}
function renderNumberBoard(){if(!state)return;const b=$('number-board');const main=$('host-main-number-board');const total=state.config.numberMax-state.config.numberMin+1;if($('number-board-total'))$('number-board-total').textContent=total;if($('host-main-board-count'))$('host-main-board-count').textContent=total;if(me.isHost){fillNumberBoard(b);fillNumberBoard(main);}}
function loadMyCard(){if(me.isHost)return;request('get_my_card',{},res=>{if(!res?.ok)return;myCard=res.myCard||null;renderMyCard();});}
// The 25 buttons are built once per card and then only change class. Rebuilding
// them on every update swallowed taps that were in progress.
function renderMyCard(){
 if(me.isHost)return;
 const grid=$('my-card-grid');
 if(!myCard){grid.dataset.cardId='';grid.innerHTML='';$('my-card-number').textContent='ไม่มีบัตรในรอบนี้';return;}
 $('my-card-number').textContent=`บัตร #${pad(myCard.cardNumber)}`;
 if(grid.dataset.cardId!==myCard.cardId){
  grid.dataset.cardId=myCard.cardId;grid.innerHTML='';
  myCard.numbers.flat().forEach(n=>{const e=document.createElement('button');e.type='button';e.className='cell';e.textContent=n;e.onclick=()=>markNumber(n,e);grid.appendChild(e);});
 }
 const called=new Set(state?.calledNumbers||[]),marked=new Set(myCard.markedNumbers||[]);
 [...grid.children].forEach(e=>{const n=+e.textContent;e.classList.toggle('ready',called.has(n));e.classList.toggle('marked',marked.has(n));if(!marked.has(n))e.classList.remove('bingo-hit');});
}
function markNumber(n,e){
 if(!(state?.calledNumbers||[]).includes(n))return toast('เลขนี้ยังไม่ออก','error');
 const cardId=myCard?.cardId;
 request('mark_number',{number:n},res=>{
  if(!res?.ok)return toast(res?.error||'ทำเครื่องหมายไม่สำเร็จ','error');
  if(myCard?.cardId!==cardId)return;
  myCard.markedNumbers=res.markedNumbers;if(res.bingo)e.classList.add('bingo-hit');renderMyCard();
 });
}
function renderWinners(s){const list=$('host-winners');if(!list||!s)return;const ws=s.winners||[];$('winner-count').textContent=ws.length;list.innerHTML=ws.length?ws.map((w,i)=>`<div class="winner-item"><span class="winner-medal">${i===0?'🥇':i===1?'🥈':'🏆'}</span><div><b>${esc(w.playerName)}</b><small>บัตร #${pad(w.cardNumber)} • ${esc(w.pattern)}</small></div></div>`).join(''):'<div class="empty">ยังไม่มีใคร Bingo 🎯</div>';}
function renderHostPlayers(){const list=$('host-player-list');if(!list||!state)return;const visible=state.players;$('host-player-count').textContent=visible.length;list.innerHTML=visible.map(p=>{const winner=(state.winners||[]).some(w=>w.playerId===p.playerId);const canKick=me.isHost&&!p.isHost&&(state.gameStatus==='lobby'||state.gameStatus==='ended');const kick=canKick?`<button class="kick-btn" data-kick-host="${p.playerId}" type="button">เตะ</button>`:'';return `<div class="host-player"><div><b>${p.isHost?'👑 ':''}${esc(p.playerName)} ${winner?'🏆 BINGO':''}</b><small>${p.selectedCardId?'บัตร #'+pad(getCardNumber(p.selectedCardId)):'ยังไม่เลือกบัตร'} • ✓ ${p.markedCount||0} ดวง ${winner?'• BINGO แล้ว':''}${!p.isHost&&!p.connected?' • 🔌 ออฟไลน์':''}</small></div><span class="online ${p.connected?'on':''}"></span>${kick}</div>`;}).join('');list.querySelectorAll('[data-kick-host]').forEach(btn=>{btn.onclick=()=>{const p=state.players.find(x=>x.playerId===btn.dataset.kickHost);if(!p)return;if(confirm(`ต้องการเตะ "${p.playerName}" ออกจากห้องใช่ไหม?`)){request('kick_player',{targetPlayerId:p.playerId},res=>{if(!res?.ok)toast(res.error||'เตะผู้เล่นไม่สำเร็จ','error');else toast(`นำ ${p.playerName} ออกจากห้องแล้ว`,'success');});}};});}
function openBingo(info){$('bingo-names').innerHTML=`<div class="winner-big">🏆 ${esc(info.playerName)}</div><div class="winner-card">บัตร #${pad(info.cardNumber)}</div><div class="winner-pattern">${esc(info.pattern)}</div>`;$('modal-bingo').classList.remove('hidden');}
function renderHostNextRoundPlayers(){const wrap=$('host-next-round-players');if(!wrap||!state||!me.isHost||state.gameStatus!=='ended')return;const players=state.players.filter(p=>!p.isHost);wrap.innerHTML=players.length?players.map(p=>{const choice=state.playAgainChoices?.[p.playerId];const status=!p.connected?'🔌 ออฟไลน์ • ไม่ได้นับในการรอรอบใหม่':choice==='new'?(p.selectedCardId?'🎟️ เลือกบัตรใหม่แล้ว':'🎟️ กำลังเลือกบัตรใหม่'):choice==='reuse'?'♻️ ใช้บัตรเดิม':'⏳ ยังไม่เลือก';return `<div class="next-player-row"><div><b>${esc(p.playerName)}</b><small>${status}</small></div><button class="kick-btn" data-kick-next="${p.playerId}" type="button">เตะ</button></div>`;}).join(''):'<div class="empty">ยังไม่มีผู้เล่นในรอบถัดไป</div>';wrap.querySelectorAll('[data-kick-next]').forEach(btn=>{btn.onclick=()=>{const p=state.players.find(x=>x.playerId===btn.dataset.kickNext);if(!p)return;if(confirm(`ต้องการเตะ "${p.playerName}" ออกจากห้องใช่ไหม?`)){request('kick_player',{targetPlayerId:p.playerId},res=>{if(!res?.ok)toast(res.error||'เตะผู้เล่นไม่สำเร็จ','error');});}};});}
function renderNextRoundControls(){
 const box=$('host-next-round-box');
 const btn=$('btn-host-next-round');
 const statusEl=$('host-next-round-status');
 if(!box||!btn||!statusEl)return;
 const show=!!me.isHost && state?.gameStatus==='ended';
 box.classList.toggle('hidden',!show);
 if(!show)return;
 renderHostNextRoundPlayers();
 const s=getNextRoundStatus();
 if(!s.hasPlayers){
   const offline=(state.players||[]).filter(p=>!p.isHost).length;
   statusEl.textContent=offline?`🔌 ผู้เล่นออฟไลน์ทั้งหมด ${offline} คน • รอให้กลับเข้ามา หรือเปิดห้องรอชุดใหม่ (คนเดิมจะถูกนำออก)`:'✅ ผู้เล่นชุดเดิมออกจากห้องหมดแล้ว • พร้อมรอผู้เล่นใหม่';
   btn.disabled=false;
   btn.textContent='🏠 เปิดรอผู้เล่นชุดใหม่';
   btn.dataset.mode='reset';
 }else if(!s.allChosen){
   const offlineCount=(state.players||[]).filter(p=>!p.isHost&&!p.connected).length;
   statusEl.textContent=`⏳ รอผู้เล่นเลือกว่าจะใช้บัตรเดิม/รับบัตรใหม่ ${s.chosen}/${s.total} คน${offlineCount?` • 🔌 ออฟไลน์ ${offlineCount} คน (ไม่ได้นับ)`:''}`;
   btn.disabled=true;
   btn.textContent='⏳ รอการเลือกของผู้เล่น';
   btn.dataset.mode='next';
 }else if(!s.allReady){
   const ready=s.players.filter(p=>!!p.selectedCardId).length;
   statusEl.textContent=`🎟️ ผู้เล่นเลือกบัตรแล้ว ${ready}/${s.total} คน`;
   btn.disabled=true;
   btn.textContent='⏳ รอผู้เล่นเลือกบัตร';
 }else{
   const offlineCount=(state.players||[]).filter(p=>!p.isHost&&!p.connected).length;
   statusEl.textContent=`✅ ผู้เล่นที่ออนไลน์พร้อมแล้ว ${s.total}/${s.total} คน${offlineCount?` • 🔌 ออฟไลน์ ${offlineCount} คน`:''}`;
   btn.disabled=false;
   btn.textContent='🎮 เริ่มรอบใหม่';
   btn.dataset.mode='next';
 }
}

function renderResults(ws){const list=$('results-list');list.innerHTML=ws.length?ws.map((w,i)=>`<div class="result-row"><b>${i+1}. ${esc(w.playerName)}</b><span>บัตร #${pad(w.cardNumber)}</span></div>`).join(''):'<div class="empty">ยังไม่มีผู้ชนะ</div>';
 const showChoices=!me.isHost; $('play-again-options').classList.toggle('hidden',!showChoices); $('results-wait-hint').classList.toggle('hidden',showChoices || me.isHost);
 if(showChoices && !isChoosingNewCard){
   const mePlayer=state?.players?.find(p=>p.playerId===me.playerId);
   const mine=state?.playAgainChoices?.[me.playerId];
   const isNewPlayer=!mePlayer?.selectedCardId;
   $('play-again-status').textContent=mine?`เลือกแล้ว: ${mine==='new'?'🎟️ รับบัตรใหม่':'♻️ ใช้บัตรเดิม'} — รอ Host เริ่มรอบใหม่…`:isNewPlayer?'ผู้เล่นใหม่ — กรุณารับบัตรใหม่เพื่อเข้ารอบถัดไป':'ยังไม่ได้เลือกสำหรับรอบถัดไป';
   $('btn-new-card').disabled=!!mine;
   $('btn-reuse-card').disabled=!!mine || isNewPlayer;
   $('btn-reuse-card').classList.toggle('hidden',isNewPlayer);
 }
 renderNextRoundControls();
}

function leaveRoom(){if(!me.roomCode)return;const host=me.isHost;const ok=confirm(host?'ออกจากห้องในฐานะ Host? ห้องจะถูกปิดและผู้เล่นทั้งหมดจะออกด้วย':'ต้องการออกจากห้องนี้ใช่ไหม?');if(!ok)return;request('leave_room',{},res=>{if(res?.offline||res?.timedOut)return toast(res.error,'error');goHome('ออกจากห้องแล้ว','success');});}
$('btn-leave-lobby').onclick=leaveRoom;$('btn-leave-game').onclick=leaveRoom;$('btn-leave-results').onclick=leaveRoom;
$('btn-draw-number').onclick=()=>{const btn=$('btn-draw-number');btn.disabled=true;request('draw_number',{},res=>{btn.disabled=false;if(!res?.ok)toast(res?.error||'สุ่มเลขไม่สำเร็จ','error');});};
$('btn-end-game').onclick=()=>{if(confirm('ต้องการจบเกมตอนนี้ใช่ไหม?'))request('end_game',{},res=>{if(!res?.ok)toast(res.error,'error');});};
function choosePlayAgain(choice){request('play_again_choice',{choice},res=>{if(!res?.ok)return toast(res.error,'error'); if($('play-again-status'))$('play-again-status').textContent=`เลือกแล้ว: ${choice==='new'?'🎟️ รับบัตรใหม่':'♻️ ใช้บัตรเดิม'} — รอ Host เริ่มรอบใหม่…`;});}
$('btn-new-card').onclick=()=>choosePlayAgain('new');
$('btn-reuse-card').onclick=()=>choosePlayAgain('reuse');
$('btn-host-next-round').onclick=()=>{
 const mode=$('btn-host-next-round').dataset.mode||'next';
 const event=mode==='reset'?'host_reset_room':'start_next_round';
 request(event,{},res=>{
   if(!res?.ok)return toast(res.error||'การทำรายการไม่สำเร็จ','error');
   if(event==='host_reset_room'){screen('screen-lobby');renderAll();toast('เปิดห้องรอผู้เล่นใหม่แล้ว 🎉','success');}
 });
};
