'use strict';
const $=id=>document.getElementById(id);
const store={get(k){try{return localStorage.getItem(k)||''}catch{return ''}},set(k,v){try{localStorage.setItem(k,v);return true}catch{return false}},remove(k){try{localStorage.removeItem(k)}catch{}}};
let key=store.get('yorimichi.apiKey');
const mapStyles=['pale','std','smooth'];
let mapStyle=store.get('yorimichi.mapStyle');if(!mapStyles.includes(mapStyle))mapStyle='pale';
let mapExpanded=false;
let points={start:null,goal:null}, active='start', map=null,tiles=null,markers={}, routeLayer=null, route=null, routeEpoch=0, searches={start:0,goal:0};
const fields=['explore','difficulty','count','detour','goalRule','timeLimit'];
function screen(name){if(mapExpanded)expandMap(false);for(const n of ['home','setup','summary'])$(n).hidden=n!==name;window.scrollTo(0,0);if(name==='setup'){initMap();if(map)setTimeout(()=>map.invalidateSize(),80)}}
function initMap(){if(map)return;if(!window.L){$('map').textContent='地図ライブラリを読み込めません。緯度・経度で地点を指定できます。';return;}map=L.map('map',{minZoom:5,maxZoom:19}).setView([35.1709,136.8815],12);setTiles();L.control.scale({imperial:false,position:'bottomleft'}).addTo(map);map.on('click',e=>{if(active)setPoint(active,e.latlng.lat,e.latlng.lng)});map.on('locationerror',()=>{});refreshMarkers();}
function setTiles(){
  if(!map)return;
  if(tiles)map.removeLayer(tiles);
  const gsi='出典：<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>';
  const geo='Powered by <a href="https://www.geoapify.com/">Geoapify</a> | © <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  $('mapStyle').value=mapStyle;
  if(mapStyle==='smooth'&&key){
    const retina=window.devicePixelRatio>1?'@2x':'';
    tiles=L.tileLayer('https://maps.geoapify.com/v1/tile/osm-bright-smooth/{z}/{x}/{y}'+retina+'.png?apiKey='+encodeURIComponent(key),{maxZoom:19,attribution:geo});
  }else{
    const type=mapStyle==='std'?'std':'pale';
    tiles=L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/'+type+'/{z}/{x}/{y}.png',{maxNativeZoom:18,maxZoom:19,attribution:gsi});
  }
  $('tileStatus').textContent=mapStyle==='smooth'&&!key?'カラー地図にはAPIキーが必要です。淡色地図を表示しています。':'';
  let failed=0;const current=tiles;
  tiles.on('tileerror',()=>{if(tiles===current&&++failed>=3)$('tileStatus').textContent='地図の読み込みに失敗しました。地図の種類を切り替えるか、通信状況を確認してください。';});
  tiles.on('tileload',()=>{if(tiles===current){failed=0;if(!(mapStyle==='smooth'&&!key))$('tileStatus').textContent='';}});
  tiles.addTo(map);
}
function expandMap(on){
  mapExpanded=Boolean(on);$('mapFrame').classList.toggle('expanded',mapExpanded);document.body.classList.toggle('map-expanded',mapExpanded);
  $('expandMap').textContent=mapExpanded?'閉じる':'全画面';$('expandMap').setAttribute('aria-expanded',String(mapExpanded));
  if(map)requestAnimationFrame(()=>{map.invalidateSize();if(routeLayer)fitRoute();else if(points.start||points.goal)fitPoints();});
}
function fitRoute(){if(!map||!routeLayer)return;const b=routeLayer.getBounds();for(const p of Object.values(points))if(p)b.extend([p.lat,p.lon]);if(b.isValid())map.fitBounds(b,{padding:[52,50],maxZoom:18});}
function showRoute(feature){if(routeLayer)map.removeLayer(routeLayer);routeLayer=L.featureGroup([
  L.geoJSON(feature,{interactive:false,style:{color:'#ffffff',weight:10,opacity:1,lineCap:'round',lineJoin:'round'}}),
  L.geoJSON(feature,{interactive:false,style:{color:'#2176e5',weight:6,opacity:1,lineCap:'round',lineJoin:'round'}})
]).addTo(map);fitRoute();}
function pick(type){active=type;$('pickStart').classList.toggle('selected',type==='start');$('pickGoal').classList.toggle('selected',type==='goal');$('mapHint').textContent=type?'地図をタップして'+(type==='start'?'出発地点':'ゴール')+'を指定。':'地図を自由に移動できます。地点を変更する場合は上のボタンを選択。';}
function setPoint(type,lat,lon,name){if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;searches[type]++;$(type+'Results').hidden=true;$(type+'Results').replaceChildren();points[type]={lat,lon,name:name||`${lat.toFixed(5)}, ${lon.toFixed(5)}`};$(type+'Query').value=name||'';$(type+'Chosen').textContent='選択済み：'+points[type].name;invalidateRoute();refreshMarkers();if(points.start&&points.goal)pick(null);else if(type==='start')pick('goal');else pick('start');updateButtons();}
function refreshMarkers(){if(!map)return;for(const type of ['start','goal']){if(markers[type]){map.removeLayer(markers[type]);delete markers[type];}const p=points[type];if(p){markers[type]=L.marker([p.lat,p.lon],{icon:L.divIcon({className:'',html:`<div class="map-pin ${type}"><span>${type==='start'?'出発':'到着'}</span><i></i></div>`,iconSize:[52,41],iconAnchor:[26,38]}),title:type==='start'?'スタート':'ゴール'}).addTo(map);}}}
function fitPoints(){if(!map)return;const p=Object.values(points).filter(Boolean);if(p.length===1)map.setView([p[0].lat,p[0].lon],16);else if(p.length===2)map.fitBounds(p.map(x=>[x.lat,x.lon]),{padding:[40,40],maxZoom:17});}
function invalidateRoute(){routeEpoch++;route=null;if(routeLayer&&map){map.removeLayer(routeLayer);routeLayer=null}$('routeInfo').hidden=true;$('routeStatus').textContent='';$('routeBtn').textContent='徒歩ルートを確認する';}
function updateButtons(){const ready=points.start&&points.goal;const distinct=ready&&(Math.abs(points.start.lat-points.goal.lat)>1e-6||Math.abs(points.start.lon-points.goal.lon)>1e-6);$('routeBtn').disabled=!distinct;$('saveBtn').disabled=!distinct;}
async function request(path,params){const u=new URL('https://api.geoapify.com/v1/'+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);u.searchParams.set('apiKey',key);const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);try{const r=await fetch(u,{signal:controller.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(timer)}}
function searchMessage(type,message){const el=$(type+'Results');el.replaceChildren();const p=document.createElement('p');p.className='tiny muted';p.textContent=message;el.append(p);el.hidden=false;}
function normalizePlace(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/[\s,、，・。()（）「」\-‐]/g,'');}
function placeNames(r){const raw=r.datasource?.raw||{};return [r.name,r.address_line1,raw.name,raw['name:ja'],raw['official_name'],raw['alt_name']].flatMap(x=>String(x||'').split(';')).map(normalizePlace).filter(Boolean);}
function matchPlace(q,r){
  const target=normalizePlace(q), names=placeNames(r), address=normalizePlace(r.formatted), locality=[r.city,r.town,r.municipality,r.county,r.state,r.district,r.suburb].map(normalizePlace).filter(Boolean);
  if(names.includes(target))return 100;
  if(names.some(n=>n.includes(target)))return 85;
  // Station names in map data often omit the Japanese station suffix.
  const station=target.match(/^(.+)駅$/);const railway=String([r.category,r.datasource?.raw?.railway,r.datasource?.raw?.public_transport].filter(Boolean).join(' '));
  if(station&&names.includes(station[1])&&/railway|station|train|transport/.test(railway))return 95;
  // Require the same municipality for city hall aliases, not just the same suffix.
  const hall=target.match(/^(.+?)(市役所|区役所|町役場|村役場)$/);
  if(hall){const city=hall[1]+hall[2][0];if(locality.includes(city)&&names.some(n=>n===hall[2]||n.includes(target)))return 90;return 0;}
  if(target.length>=3&&address.includes(target))return 75;
  // When a user adds a prefecture/city to a facility name, allow all tokens to match.
  const tokens=String(q).trim().split(/[\s　]+/).map(normalizePlace).filter(Boolean);
  if(tokens.length>1&&tokens.every(t=>address.includes(t)||names.some(n=>n.includes(t))))return 80;
  return 0;
}
function rankPlaces(q,rows){const unique=new Map();for(const r of rows){if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon))continue;const score=matchPlace(q,r);if(!score)continue;const id=r.place_id||`${r.lat.toFixed(5)},${r.lon.toFixed(5)}`;const old=unique.get(id);if(!old||score>old.score)unique.set(id,{r,score});}return [...unique.values()].sort((a,b)=>b.score-a.score||(a.r.distance??Infinity)-(b.r.distance??Infinity)||(b.r.rank?.confidence??0)-(a.r.rank?.confidence??0)).slice(0,6).map(x=>x.r);}
async function search(type){
  const q=$(type+'Query').value.trim(),epoch=++searches[type];
  if(!q){searchMessage(type,'地名を入力してください。');return}if(!key){searchMessage(type,'地図設定でAPIキーを入力するか、地図をタップしてください。');return}
  searchMessage(type,'検索中…');
  const opposite=points[type==='goal'?'start':'goal'];const center=map?.getCenter();const ref=opposite|| (center?{lat:center.lat,lon:center.lng}:null);
  const params={text:q,lang:'ja',limit:20,filter:'countrycode:jp',format:'json'};if(ref)params.bias=`proximity:${ref.lon},${ref.lat}`;
  try{
    const data=await request('geocode/search',params);if(epoch!==searches[type])return;
    let results=rankPlaces(q,data.results||[]);
    if(results.length<2){try{const extra=await request('geocode/autocomplete',params);if(epoch!==searches[type])return;results=rankPlaces(q,[...(data.results||[]),...(extra.results||[])]);}catch(e){if(!results.length)throw e;}}
    if(epoch!==searches[type])return;
    if(!results.length){searchMessage(type,'一致する施設が見つかりませんでした。「愛知県 刈谷市役所」のように都道府県・市名を追加するか、地図から指定してください。');return}
    const box=$(type+'Results');box.replaceChildren();for(const r of results){const b=document.createElement('button');const label=r.name&&!(r.formatted||'').includes(r.name)?[r.name,r.formatted].filter(Boolean).join(' / '):(r.formatted||r.name||`${r.lat}, ${r.lon}`);b.textContent=label;b.onclick=()=>{setPoint(type,r.lat,r.lon,label);fitPoints()};box.append(b)}box.hidden=false;
  }catch(e){if(epoch===searches[type])searchMessage(type,e.message==='HTTP 401'?'APIキーが認証されませんでした。地図設定を確認してください。':'検索できませんでした。通信状況を確認するか、地図から指定してください。')}
}
async function getRoute(){if(!key){$('routeStatus').textContent='徒歩ルート検索には地図設定でAPIキーが必要です。';return}if(!points.start||!points.goal)return;const epoch=++routeEpoch;const a=points.start,b=points.goal;$('routeBtn').disabled=true;$('routeBtn').textContent='検索中…';$('routeStatus').textContent='';try{const data=await request('routing',{waypoints:`${a.lat},${a.lon}|${b.lat},${b.lon}`,mode:'walk',format:'geojson',units:'metric'});if(epoch!==routeEpoch)return;const f=data.features?.[0];if(!f?.geometry||!Number.isFinite(f.properties?.distance)||!Number.isFinite(f.properties?.time))throw Error('no route');if(map)showRoute(f);pick(null);route={distance:f.properties.distance,time:f.properties.time,geometry:f.geometry};$('routeInfo').textContent=`徒歩ルート：約 ${(route.distance/1000).toFixed(2)} km ・ 約 ${Math.ceil(route.time/60)} 分`;$('routeInfo').hidden=false;$('routeStatus').textContent='地図情報による推定値です。現地の安全・通行状況を優先してください。';}catch(e){if(epoch===routeEpoch)$('routeStatus').textContent='徒歩ルートを取得できませんでした。地点・APIキー・通信状況をご確認ください。';}finally{if(epoch===routeEpoch){$('routeBtn').textContent='徒歩ルートを確認する';updateButtons()}}}
function locate(){if(!navigator.geolocation){$('mapHint').textContent='位置情報が利用できません。地図から指定してください。';return}$('locateBtn').disabled=true;$('mapHint').textContent='現在地を取得中…';navigator.geolocation.getCurrentPosition(p=>{setPoint('start',p.coords.latitude,p.coords.longitude,'現在地');fitPoints();$('locateBtn').disabled=false;},()=>{$('mapHint').textContent='現在地を取得できません。HTTPS・位置情報の許可をご確認ください。';$('locateBtn').disabled=false},{enableHighAccuracy:true,timeout:12000,maximumAge:0})}
function syncFields(){$('detourValue').textContent=$('detour').value+' m';$('timeWrap').hidden=$('goalRule').value!=='timed'}
function savedPlan(){return {schema:1,createdAt:new Date().toISOString(),points:JSON.parse(JSON.stringify(points)),route,settings:Object.fromEntries(fields.map(f=>[f,$(f).value])),categories:[...$('categories').querySelectorAll('input:checked')].map(x=>x.value)}}
function savePlan(){if(!points.start||!points.goal||$('saveBtn').disabled)return;if($('goalRule').value==='timed'&&!$('timeLimit').checkValidity()){$('timeLimit').reportValidity();return}const plan=savedPlan();const stored=store.set('yorimichi.plan',JSON.stringify(plan));const el=$('summaryBody');el.replaceChildren();const rows=[['スタート',points.start.name],['ゴール',points.goal.name],['探索方式',$('explore').selectedOptions[0].textContent],['難易度',$('difficulty').selectedOptions[0].textContent],['目標スタンプ数',$('count').value+' 個'],['寄り道の許容範囲',$('detour').value+' m'],['徒歩ルート',route?`${(route.distance/1000).toFixed(2)} km / ${Math.ceil(route.time/60)} 分`:'未取得'],['保存先',stored?'このブラウザ':'一時表示のみ（保存不可）']];for(const [k,v] of rows){const row=document.createElement('div');row.className='summaryrow';const small=document.createElement('small');small.textContent=k;row.append(small,document.createTextNode(v));el.append(row)}screen('summary')}
function restore(){try{const p=JSON.parse(store.get('yorimichi.plan'));if(p?.schema!==1)return;for(const type of ['start','goal']){const pt=p.points?.[type];if(pt&&Number.isFinite(pt.lat)&&Number.isFinite(pt.lon))setPoint(type,pt.lat,pt.lon,pt.name)}for(const f of fields){if(p.settings?.[f]!=null)$(f).value=p.settings[f]}if(Array.isArray(p.categories))for(const cb of $('categories').querySelectorAll('input'))cb.checked=p.categories.includes(cb.value);syncFields();}catch{}}
$('homeBtn').onclick=$('summaryHome').onclick=()=>screen('home');$('newBtn').onclick=()=>{screen('setup');fitPoints()};$('editBtn').onclick=()=>screen('setup');$('pickStart').onclick=()=>pick('start');$('pickGoal').onclick=()=>pick('goal');$('locateBtn').onclick=locate;$('routeBtn').onclick=getRoute;$('saveBtn').onclick=savePlan;$('detour').oninput=$('goalRule').onchange=syncFields;
$('coordBtn').onclick=()=>{if(!$('lat').value.trim()||!$('lon').value.trim()||!$('lat').checkValidity()||!$('lon').checkValidity()){$('mapHint').textContent='有効な緯度・経度を入力してください。';return}const lat=Number($('lat').value),lon=Number($('lon').value);if(Math.abs(lat)>90||Math.abs(lon)>180){$('mapHint').textContent='緯度は±90、経度は±180の範囲で指定してください。';return}if(!active){$('mapHint').textContent='出発地点かゴールを選んでください。';return}setPoint(active,lat,lon);fitPoints()};
for(const b of document.querySelectorAll('[data-search]'))b.onclick=()=>search(b.dataset.search);for(const type of ['start','goal']){$(type+'Query').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search(type)}});$(type+'Query').addEventListener('input',()=>{searches[type]++;$(type+'Results').hidden=true;if(points[type]){points[type]=null;$(type+'Chosen').textContent='未設定';invalidateRoute();refreshMarkers();updateButtons();}});}
$('settingsBtn').onclick=()=>{$('apiKey').value=key;$('keyStatus').textContent='';$('settings').showModal()};$('saveKey').onclick=()=>{const v=$('apiKey').value.trim();if(!v){$('keyStatus').textContent='APIキーを入力してください。';return}key=v;const ok=store.set('yorimichi.apiKey',key);invalidateRoute();searches.start++;searches.goal++;setTiles();updateButtons();$('keyStatus').textContent=ok?'保存しました。':'このセッション内のみ利用できます。';$('settings').close()};$('clearKey').onclick=()=>{key='';store.remove('yorimichi.apiKey');$('apiKey').value='';invalidateRoute();searches.start++;searches.goal++;setTiles();updateButtons();$('keyStatus').textContent='削除しました。'};
$('mapStyle').value=mapStyle;$('mapStyle').onchange=()=>{const v=$('mapStyle').value;if(!mapStyles.includes(v))return;mapStyle=v;store.set('yorimichi.mapStyle',v);setTiles()};$('expandMap').onclick=()=>expandMap(!mapExpanded);$('fitMap').onclick=()=>routeLayer?fitRoute():fitPoints();document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mapExpanded)expandMap(false)});
restore();syncFields();updateButtons();
