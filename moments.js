'use strict';
(()=>{
 const MAX=30, dialog=$('momentDialog');let ctx=null,revision=0,loading=false;
 const playing=g=>!!g&&game===g&&!g.finished&&!$('play').hidden;
 const delay=(first=false)=>(first?8+Math.random()*10:15+Math.random()*15)*60000;
 function commonNext(g,now=Date.now()){let t=g.started+(8+(g.started%11))*60000,i=0;while(t<=now&&i<1500){t+=(15+((g.started+i*7)%16))*60000;i++;}return t;}
 function ensure(g){if(!Array.isArray(g.moments))g.moments=[];if(!g.momentSchedule)g.momentSchedule={enabled:true,next:g.party?commonNext(g):Date.now()+delay(true)};return g.momentSchedule;}
 function due(g){const s=ensure(g);return s.enabled!==false&&g.moments.length<MAX&&Date.now()>=s.next;}
 function defer(g){ensure(g).next=g.party?commonNext(g):Date.now()+delay();void queueDraft(g);}
 function available(){return !document.hidden&&!photoBusy&&!goalBusy&&!pauseBusy&&!mapExpanded&&!document.querySelector('dialog[open]');}
 function refresh(){const g=game;if(!playing(g)){$('arrivalActions').hidden=$('momentPrompt').hidden=true;return;}const s=ensure(g);$('arrivalActions').hidden=planJourney(g.plan)==='free';$('arrivalMoment').textContent=g.goalArrival?'到着済み · 記念写真':'ゴールに到着した';$('arrivalMoment').disabled=photoBusy||goalBusy||pauseBusy;$('momentEnabled').checked=s.enabled!==false;$('momentPrompt').hidden=!due(g)||!available()||!!g.goalArrival;}
 function clear(){revision++;ctx=null;loading=false;$('momentPreview').hidden=true;$('momentPreview').removeAttribute('src');$('momentCamera').value='';$('momentLibrary').value='';}
 function controls(){if(!ctx)return;const full=ctx.g.moments.length>=MAX;$('momentTake').disabled=$('momentChoose').disabled=loading||full;$('momentSave').disabled=$('momentFinish').disabled=loading||!ctx.photo||full;$('momentWithout').disabled=loading;$('momentStatus').textContent=full?'今回の記念写真は30枚までです。':ctx.status||'';}
 function open(g,kind){if(!playing(g)||!available())return;ensure(g);clear();ctx={g,kind,photo:null,status:''};const goal=kind==='goal';$('momentTitle').textContent=goal?'ゴールの記念に。':'今、この瞬間を。';$('momentDescription').textContent=goal?'到着した場所や、一緒に歩いた人との記念写真を残そう。':'ふとした瞬間を、今日だけの思い出に。';$('momentFinish').hidden=$('momentWithout').hidden=!goal;controls();dialog.showModal();refresh();}
 function close(){if(dialog.open)dialog.close();clear();refresh();}
 async function select(file,camera){const c=ctx;if(!file||!c||loading||!playing(c.g)||photoBusy||goalBusy)return;const id=++revision;loading=true;c.status='写真を読み込み中…';controls();try{const [photo,location]=await Promise.all([bounded(preparePhoto(file),20000),recordPhotoPosition(c.g,camera)]);if(ctx!==c||id!==revision||!playing(c.g))return;if(location)photo.location=location;c.photo=photo;$('momentPreview').src=photo.preview;$('momentPreview').hidden=false;c.status='写真を確認して保存してください。';}catch(e){if(ctx===c&&id===revision)c.status=e.message||'写真を読み込めませんでした。';}finally{if(ctx===c&&id===revision){loading=false;controls();}}}
 function commit(finish=false){const c=ctx;if(!c||loading||!playing(c.g)||!c.photo||c.g.moments.length>=MAX)return;const g=c.g;g.moments.push({kind:'moment',momentType:c.kind,title:c.kind==='goal'?'ゴール記念写真':'今、この瞬間を。',foundAt:Date.now(),photo:c.photo});if(c.kind==='random')defer(g);close();if(finish)finishGame(g.goalArrival?'clear':'early');else{renderGame();$('playStatus').textContent='記念写真を保存しました。';}}
 function dismiss(){const c=ctx;if(c?.kind==='random'&&playing(c.g))defer(c.g);close();}
 $('arrivalMoment').onclick=()=>{const g=game;if(!playing(g)||!available()||planJourney(g.plan)==='free')return;if(!g.goalArrival){if(!confirm('ゴールに到着しましたか？ 自己申告で到着を記録します。'))return;noteGoal(g,'manual');}open(g,'goal');};
 $('momentOpen').onclick=()=>{if(playing(game)&&due(game))open(game,'random');};$('momentSkip').onclick=()=>{if(playing(game)){defer(game);refresh();}};
 $('momentEnabled').onchange=()=>{if(!playing(game))return;const s=ensure(game);s.enabled=$('momentEnabled').checked;if(s.enabled)s.next=game.party?commonNext(game):Date.now()+delay(true);void queueDraft(game);refresh();};
 for(const [button,input,camera] of [['momentTake','momentCamera',true],['momentChoose','momentLibrary',false]]){$(button).onclick=()=>{$(input).value='';$(input).click();};$(input).onchange=()=>select($(input).files?.[0],camera);}
 $('momentSave').onclick=()=>commit(false);$('momentFinish').onclick=()=>commit(true);$('momentWithout').onclick=()=>{if(!ctx||loading||!playing(ctx.g))return;const g=ctx.g;close();finishGame(g.goalArrival?'clear':'early');};$('momentLater').onclick=$('momentClose').onclick=dismiss;
 dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
 const oldAll=allStamps;allStamps=function(g){return [...oldAll(g),...(g.moments||[])].sort((a,b)=>a.foundAt-b.foundAt);};
 const oldRender=renderGame;renderGame=function(){if(playing(game))ensure(game);oldRender();refresh();};
 const oldNote=noteGoal;noteGoal=function(g,method){oldNote(g,method);refresh();};
 const oldScreen=screen;screen=function(n){if(n!=='play'&&dialog.open)close();oldScreen(n);refresh();};
 setInterval(()=>{if(!document.hidden&&playing(game))refresh();},3000);document.addEventListener('visibilitychange',refresh);refresh();
})();
