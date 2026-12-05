'use strict';
// Optional foreground-only location updates. Never used to bypass photo/goal verification.
(()=>{
  const play=$('play'),nav=$('walkNav'),track=$('walkTrack'),status=$('playLocationStatus'),locate=$('playLocate');
  let watch=null, generation=0, manualPending=false, lastGameToken=null;
  const active=()=>!!game&&!game.finished&&!play.hidden&&!document.hidden;
  const scroll=el=>{if(!el)return;if(mapExpanded)expandMap(false);el.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};
  function refresh(){const playing=!!game&&!game.finished&&!play.hidden;nav.hidden=!playing;document.body.classList.toggle('walk-active',playing);if(playing){$('walkNavCount').textContent=$('playProgress').textContent;$('walkNavClock').textContent=$('playClock').textContent.split('（')[0];}if(!active()||lastGameToken!==gameToken){stop(false);lastGameToken=gameToken;}}
  function stop(notify=true){generation++;if(watch!==null){navigator.geolocation?.clearWatch(watch);watch=null;}manualPending=false;locate.disabled=false;track.setAttribute('aria-pressed','false');track.textContent='現在地の連続更新 OFF';if(notify&&active())status.textContent='連続更新を停止しました。';}
  function position(p,center){if(!active())return;const c=p.coords, pos={lat:c.latitude,lon:c.longitude,accuracy:c.accuracy};if(!Number.isFinite(pos.lat)||!Number.isFinite(pos.lon)||!Number.isFinite(pos.accuracy)||pos.accuracy<0)return;
    if(map&&window.L){const point=[pos.lat,pos.lon];if(gamePositionMarker)gamePositionMarker.setLatLng(point);else gamePositionMarker=L.circleMarker(point,{radius:8,color:'#fff',weight:3,fillColor:'#2176e5',fillOpacity:1}).addTo(map);if(center)map.setView(point,Math.max(16,map.getZoom()),{animate:false});}
    observeGoalPosition(pos);const n=game.mode==='nearby'?unlockNearby(game,pos):0;
    status.textContent=`現在地を取得（精度 約${Math.round(pos.accuracy)}m）`+(pos.accuracy>100?'。精度不足のため自動解放しません。':n?`。${n}件の謎を解放しました。`:'。');if(n)renderGame();
  }
  locate.onclick=()=>{if(!active()||manualPending)return;if(!navigator.geolocation){status.textContent='位置情報は利用できません。';return;}const token=gameToken,g= generation;manualPending=true;locate.disabled=true;status.textContent='現在地を取得中…';const valid=()=>active()&&token===gameToken&&g===generation;const finish=()=>{manualPending=false;locate.disabled=false;};try{navigator.geolocation.getCurrentPosition(p=>{if(!valid())return;finish();position(p,true);},()=>{if(!valid())return;finish();status.textContent='現在地を取得できません。位置情報の許可をご確認ください。';},{enableHighAccuracy:true,timeout:12000,maximumAge:0});}catch{finish();status.textContent='位置情報を利用できません。';}};
  track.onclick=()=>{if(!active())return;if(watch!==null){stop();return;}if(!navigator.geolocation){status.textContent='位置情報は利用できません。';return;}stop(false);const token=gameToken,g=generation;const valid=()=>active()&&token===gameToken&&g===generation;track.textContent='現在地の連続更新 ON';track.setAttribute('aria-pressed','true');status.textContent='現在地を取得中…';try{watch=navigator.geolocation.watchPosition(p=>{if(valid())position(p,false);},e=>{if(!valid())return;stop(false);status.textContent='連続更新を停止しました。位置情報の許可・通信状況を確認して再開してください。';},{enableHighAccuracy:true,timeout:20000,maximumAge:3000});}catch{stop(false);status.textContent='連続更新を開始できません。';}};
  nav.addEventListener('click',e=>{const b=e.target.closest('button[data-walk]');if(!b||!active())return;const kind=b.dataset.walk;if(kind==='finish'){requestFinish();return;}if(kind==='riddle'){const i=game.spots.findIndex(s=>s.unlocked&&!s.found&&!s.skipped);scroll(i>=0?$('riddle-'+i):game.spots.some(s=>!s.found&&!s.skipped)?$('playCards'):$('extraStamps'));}else scroll($({map:'playMap',extra:'extraStamps',book:'walkBookPanel',goal:'walkGoalPanel'}[kind]));});
  new MutationObserver(refresh).observe(play,{attributes:true,attributeFilter:['hidden']});
  const oldRender=renderGame;renderGame=function(){oldRender();refresh();};
  new MutationObserver(()=>{if(active())$('walkNavClock').textContent=$('playClock').textContent.split('（')[0];}).observe($('playClock'),{childList:true,characterData:true,subtree:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){stop(false);if(!play.hidden)status.textContent='連続更新を停止しました。必要に応じて再開してください。';}refresh();});
  window.addEventListener('pagehide',()=>stop(false));refresh();
})();
