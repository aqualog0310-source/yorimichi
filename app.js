'use strict';
const $=id=>document.getElementById(id);
const store={get(k){try{return localStorage.getItem(k)||''}catch{return ''}},set(k,v){try{localStorage.setItem(k,v);return true}catch{return false}},remove(k){try{localStorage.removeItem(k)}catch{}}};
// Public browser key: configure a dedicated, referrer-restricted key before deploying.
const configuredMapKey=String(window.YORIMICHI_MAP_CONFIG?.geoapifyBrowserKey||'').trim();
const publishedMapKey=/^[A-Za-z0-9_-]{16,128}$/.test(configuredMapKey)?configuredMapKey:'';
let key=publishedMapKey||store.get('yorimichi.apiKey');
const mapStyles=['vector','simple','smooth'];
let mapStyle=store.get('yorimichi.mapStyle');if(!mapStyles.includes(mapStyle))mapStyle='vector';
let mapExpanded=false;
let points={start:null,goal:null}, active='start', map=null,tiles=null,markers={}, routeLayer=null, route=null, routeEpoch=0, searches={start:0,goal:0};
let routeLabelMarkers=[];
let loopChoices=[], loopBusy=false;
let baseRoute=null, routeOptions=[], selectedRouteId=null, optionBusy=false, optionEpoch=0;
const fields=['journeyMode','loopKm','freeRadius','explore','difficulty','photoDifficulty','count','detour','goalRule','timeLimit','routeMode','targetKm'];
function screen(name){if(mapExpanded)expandMap(false);for(const n of ['home','setup','summary','play','result'])$(n).hidden=n!==name;window.scrollTo(0,0);if(name==='setup'){initMap();if(map)setTimeout(()=>{map.invalidateSize();if(routeLayer)fitRoute();},80)}}
function initMap(){if(map)return;if(!window.L){$('map').textContent='地図ライブラリを読み込めません。緯度・経度で地点を指定できます。';return;}map=L.map('map',{minZoom:5,maxZoom:19}).setView([35.1709,136.8815],12);setTiles();L.control.scale({imperial:false,position:'bottomleft'}).addTo(map);map.on('click',e=>{if(active)setPoint(active,e.latlng.lat,e.latlng.lng)});map.on('locationerror',()=>{});refreshMarkers();if(route)showRoute({type:"Feature",geometry:route.geometry,properties:{}});renderSpotMap();if(spotSelection.length&&routeLayer)fitRoute();map.on("moveend zoomend resize",()=>{layoutSpotLabels();layoutRouteLabels();});}
let tileEpoch=0;
const osmCredit='© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ofmCredit='<a href="https://openfreemap.org/">OpenFreeMap</a> | © <a href="https://openmaptiles.org/">OpenMapTiles</a> | '+osmCredit;
function customizeStyle(style, simple=false){
  for(const layer of style.layers||[]){
    const l=layer.layout|| (layer.layout={}), field=l['text-field'];
    if(layer.type==='symbol'&&field&&/name/.test(JSON.stringify(field))){
      l['text-field']=['coalesce',['get','name:ja'],['get','name'],['get','name:latin'],''];
      l['text-allow-overlap']=false;
      l['text-padding']=4;
      layer.paint={...layer.paint,'text-halo-color':'#ffffff','text-halo-width':1.2};
    }
    // Hide minor address/house-number layers. Keep roads, transit, and major POI labels.
    const id=layer.id.toLowerCase();
    if(layer.type==='symbol'&&/housenumber|house.?number|address/.test(id))l.visibility='none';
    if(simple&&layer.type==='symbol'&&/poi|shop/.test(id))l.visibility='none';
  }
  return style;
}
function removeTiles(){if(tiles&&map){try{map.removeLayer(tiles)}catch(e){console.warn('Map layer cleanup failed',e)}}tiles=null;}
function fallbackTiles(epoch,notice=''){
  if(epoch!==tileEpoch||!map)return;
  removeTiles();
  if(key){
    const retina=window.devicePixelRatio>1?'@2x':'';
    tiles=L.tileLayer('https://maps.geoapify.com/v1/tile/osm-bright-smooth/{z}/{x}/{y}'+retina+'.png?apiKey='+encodeURIComponent(key),{maxZoom:19,attribution:'Powered by <a href="https://www.geoapify.com/">Geoapify</a> | © <a href="https://openmaptiles.org/">OpenMapTiles</a> | '+osmCredit});
  }else{
    tiles=L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',{maxNativeZoom:18,maxZoom:19,attribution:'出典：<a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>'});
  }
  $('tileStatus').textContent=notice;
  const current=tiles;let failed=0;
  current.on('tileerror',()=>{if(tiles===current&&++failed>=3)$('tileStatus').textContent='地図を読み込めません。通信状況や地図設定を確認してください。';});
  current.addTo(map);
}
async function setTiles(){
  if(!map)return;
  const epoch=++tileEpoch;$('mapStyle').value=mapStyle;
  if(mapStyle==='smooth'){fallbackTiles(epoch);return;}
  $('tileStatus').textContent='街歩き地図を読み込み中…';
  if(!window.maplibregl||typeof L.maplibreGL!=='function'){fallbackTiles(epoch,'ベクター地図を利用できないため、予備地図を表示しています。');return;}
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
    const simple=mapStyle==='simple';
    const res=await fetch('https://tiles.openfreemap.org/styles/'+(simple?'positron':'liberty'),{signal:controller.signal});
    if(!res.ok)throw Error('map style '+res.status);
    const style=customizeStyle(await res.json(),simple);
    if(epoch!==tileEpoch)return;
    removeTiles();
    const layer=L.maplibreGL({style,interactive:false,attribution:ofmCredit,localIdeographFontFamily:'sans-serif'});
    tiles=layer;layer.addTo(map);
    const gl=layer.getMaplibreMap();
    let loaded=false;
    const fallbackTimer=setTimeout(()=>{if(!loaded&&epoch===tileEpoch&&tiles===layer)fallbackTiles(epoch,'街歩き地図が読み込めないため、予備地図を表示しています。');},15000);
    gl.once('load',()=>{loaded=true;clearTimeout(fallbackTimer);if(epoch===tileEpoch&&tiles===layer)$('tileStatus').textContent='';});
    if(gl.loaded()){loaded=true;clearTimeout(fallbackTimer);$('tileStatus').textContent='';}
    gl.on('error',e=>{if(!loaded)console.warn('Vector map load error',e.error?.message||'');});
  }catch(e){if(epoch===tileEpoch)fallbackTiles(epoch,'街歩き地図が読み込めないため、予備地図を表示しています。');}
  finally{clearTimeout(timer)}
}
function expandMap(on){
  mapExpanded=Boolean(on);$('mapFrame').classList.toggle('expanded',mapExpanded);document.body.classList.toggle('map-expanded',mapExpanded);
  $('expandMap').textContent=mapExpanded?'閉じる':'全画面';$('expandMap').setAttribute('aria-expanded',String(mapExpanded));
  if(map){const center=map.getCenter(),zoom=map.getZoom();requestAnimationFrame(()=>{map.invalidateSize({pan:false});map.setView(center,zoom,{animate:false});layoutSpotLabels();layoutRouteLabels();});}
}
function fitRoute(){if(!map)return;if(route?.kind==='free'&&points.start){const b=L.latLng(points.start.lat,points.start.lon).toBounds(route.radius*2);if(spotLayer?.getBounds().isValid())b.extend(spotLayer.getBounds());map.fitBounds(b,{padding:[40,40],maxZoom:17,animate:false});return;}if(!routeLayer)return;const b=routeLayer.getBounds();for(const p of Object.values(points))if(p)b.extend([p.lat,p.lon]);if(spotLayer&&spotLayer.getBounds().isValid())b.extend(spotLayer.getBounds());if(b.isValid())map.fitBounds(b,{padding:[52,54],maxZoom:18,animate:false});}
function moveMapToCompare(on){
  const frame=$('mapFrame'), destination=$(on?'mapCompare':'mapHome');
  $('jumpCompare').hidden=!on;
  if(on?frame.parentElement===destination:destination.nextElementSibling===frame)return;
  const center=map?.getCenter(),zoom=map?.getZoom();
  if(on)destination.append(frame);else destination.after(frame);
  if(map){map.invalidateSize({pan:false});map.setView(center,zoom,{animate:false});}
  $('otherRouteLegend').hidden=!on||routeOptions.length<2;
}
function routeLabelPositions(options){
  // Prefer a segment that is spatially distinct from other routes; use the middle when all overlap.
  const used=[];const paths=options.map(o=>routeSegments(o.route.geometry));
  return paths.map((path,i)=>{const samples=routeSamples(path);let best=samples[Math.floor(samples.length/2)],score=-Infinity;
    for(let j=1;j<samples.length-1;j++){const p=samples[j];const other=paths.filter((_,k)=>k!==i);const separation=other.length?Math.min(...other.map(q=>corridorPosition(p,q).distance)):0;
      const gap=used.length?Math.min(...used.map(q=>meters(p,q))):1000;
      const value=Math.min(200,separation)+Math.min(160,gap)-Math.abs(j/(samples.length-1)-.5)*70;
      if(value>score){best=p;score=value;}}
    used.push(best);return best;});
}
function layoutRouteLabels(){if(!map)return;const used=[];const size=map.getSize();for(const marker of routeLabelMarkers){const el=marker.getElement()?.firstElementChild;if(!el)continue;const p=map.latLngToContainerPoint(marker.getLatLng());const candidates=[[0,0],[0,-35],[0,35],[0,-70],[0,70],[-45,-35],[45,35]];let best=candidates.find(([x,y])=>p.x+x>=58&&p.x+x<=size.x-58&&p.y+y>=16&&p.y+y<=size.y-16&&used.every(q=>Math.abs(q.x-p.x-x)>=120||Math.abs(q.y-p.y-y)>=32))||[0,0];el.style.transform=`translate(${best[0]}px,${best[1]}px)`;used.push({x:p.x+best[0],y:p.y+best[1]});}}
function showRoute(feature,autoFit=true){if(!map)return;if(routeLayer)map.removeLayer(routeLayer);routeLabelMarkers=[];if(route?.kind==='free'){routeLayer=L.featureGroup([L.circle([points.start.lat,points.start.lon],{radius:route.radius,color:'#64866b',weight:2,dashArray:'6 6',fillOpacity:.05,interactive:false})]).addTo(map);$('otherRouteLegend').hidden=true;if(autoFit)fitRoute();return;}const layers=[];
  const alternatives=game?[]:routeOptions.filter(o=>o.id!==selectedRouteId);
  for(const [i,opt] of alternatives.entries()){
    const geo={type:'Feature',geometry:opt.route.geometry,properties:{}};
    layers.push(L.geoJSON(geo,{interactive:false,style:{color:'#fff',weight:9,opacity:.9}}));
    layers.push(L.geoJSON(geo,{interactive:true,style:{color:i%2?'#8190a0':'#657b93',weight:5,opacity:.9,dashArray:i%2?'8 7':null,lineCap:'round',lineJoin:'round'}}).on('click',()=>{if(!active)chooseRoute(opt.id)}));
  }
  layers.push(L.geoJSON(feature,{interactive:false,style:{color:'#ffffff',weight:10,opacity:1,lineCap:'round',lineJoin:'round'}}),L.geoJSON(feature,{interactive:false,style:{color:'#2176e5',weight:6,opacity:1,lineCap:'round',lineJoin:'round'}}));
  if(!game&&routeOptions.length>1){const positions=routeLabelPositions(routeOptions);routeOptions.forEach((o,i)=>{const p=positions[i];if(!p)return;const chosen=o.id===selectedRouteId;const label=`${Math.ceil(o.route.time/60)}分 · ${(o.route.distance/1000).toFixed(2)}km`;const marker=L.marker([p[1],p[0]],{icon:L.divIcon({className:'route-map-label-wrap',html:`<span class="route-map-label${chosen?' is-selected':''}">${label}</span>`,iconSize:[116,30],iconAnchor:[58,15]}),title:o.title,alt:o.title,zIndexOffset:1200+i,bubblingMouseEvents:false});marker.on('click',()=>{if(!active)chooseRoute(o.id)});layers.push(marker);routeLabelMarkers.push(marker);});}
  routeLayer=L.featureGroup(layers).addTo(map);$('otherRouteLegend').hidden=!!game||routeOptions.length<2;if(autoFit)fitRoute();layoutRouteLabels();}
function pick(type){if(type==='goal'&&journeyMode()!=='destination')type='start';if(type&&routeOptions.length)moveMapToCompare(false);active=type;$('pickStart').classList.toggle('selected',type==='start');$('pickGoal').classList.toggle('selected',type==='goal');$('mapHint').textContent=type?'地図をタップして'+(type==='start'?'出発地点':'ゴール')+'を指定。':'地図を自由に移動できます。地点を変更する場合は上のボタンを選択。';}
function shortName(name){return String(name||'').split(/[,，]/)[0].trim();}
function renderPoint(type){const p=points[type],input=$(type+'Query'),btn=document.querySelector(`[data-search="${type}"]`);input.readOnly=false;input.classList.toggle('confirmed',!!p);if(p)input.value=p.name;btn.textContent='検索';$(type+'Chosen').hidden=!!p;$(type+'Chosen').textContent=p?'':'未設定';}
function setPoint(type,lat,lon,name,address){if(type==='goal'&&journeyMode()!=='destination')return;if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;searches[type]++;$(type+'Results').hidden=true;$(type+'Results').replaceChildren();points[type]={lat,lon,name:shortName(name)||(type==='start'?'指定した出発地点':'指定したゴール'),address:address||name||''};renderPoint(type);syncJourneyGoal();invalidateRoute();refreshMarkers();if(points.start&&points.goal)pick(null);else if(type==='start')pick('goal');else pick('start');updateButtons();}
function refreshMarkers(){if(!map)return;for(const type of ['start','goal']){if(markers[type]){map.removeLayer(markers[type]);delete markers[type];}const p=points[type];if(p&&(type!=='goal'||journeyMode()==='destination')){markers[type]=L.marker([p.lat,p.lon],{icon:L.divIcon({className:'',html:`<div class="map-pin ${type}"><span>${type==='start'?(journeyMode()==='loop'?'出発・到着':'出発'):'到着'}</span><i></i></div>`,iconSize:[52,41],iconAnchor:[26,38]}),title:type==='start'?'スタート':'ゴール'}).addTo(map);}}}
function fitPoints(){if(!map)return;const p=Object.values(points).filter(Boolean);if(p.length===1)map.setView([p[0].lat,p[0].lon],16);else if(p.length===2)map.fitBounds(p.map(x=>[x.lat,x.lon]),{padding:[40,40],maxZoom:17});}
function invalidateRoute(){routeEpoch++;loopBusy=false;loopChoices=[];$('loopChoiceWrap').hidden=true;baseRoute=null;route=null;invalidateSpots();if(routeLayer&&map){map.removeLayer(routeLayer);routeLayer=null;routeLabelMarkers=[]}$('routeInfo').hidden=true;$('routeStatus').textContent='';$('routeBtn').textContent=journeyMode()==='loop'?'周回ルートを探す':journeyMode()==='free'?'探索範囲を設定する':'徒歩ルートを確認する';}
function updateButtons(){const ready=points.start&&points.goal;const distinct=ready&&(Math.abs(points.start.lat-points.goal.lat)>1e-6||Math.abs(points.start.lon-points.goal.lon)>1e-6);$('routeBtn').disabled=loopBusy||!(journeyMode()==='destination'?distinct:points.start);$('saveBtn').disabled=!(journeyMode()==='destination'?distinct:points.start&&validRoute(route))||optionBusy||loopBusy;$('routeBtn').textContent=loopBusy?'周回ルートを検索中…':journeyMode()==='loop'?'周回ルートを探す':journeyMode()==='free'?'探索範囲を設定する':'徒歩ルートを確認する';updateSpotButton();updateAdventureReady();}
async function request(path,params,version='v1'){const u=new URL('https://api.geoapify.com/'+version+'/'+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);u.searchParams.set('apiKey',key);const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);try{const r=await fetch(u,{signal:controller.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(timer)}}
function searchMessage(type,message){const el=$(type+'Results');el.replaceChildren();const p=document.createElement('p');p.className='tiny muted';p.textContent=message;el.append(p);el.hidden=false;}
function normalizePlace(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/[\s,、，・。()（）「」\-‐]/g,'');}
// Japanese postal addresses copied from a map often contain a postal code, full-width digits and variant dashes.
function cleanAddressText(value){return String(value||'').normalize('NFKC').replace(/[‐‑‒–—―−ー]/g,(m,offset,all)=>/\d\s*$/.test(all.slice(0,offset))&&/^\s*\d/.test(all.slice(offset+1))?'-':m).replace(/\s*-\s*/g,'-').trim();}
function japaneseAddress(q){
  let text=cleanAddressText(q);const postal=text.match(/^〒?\s*(\d{3}-?\d{4})\s*/);if(postal)text=text.slice(postal[0].length);text=text.replace(/^〒\s*/, '').replace(/\s+/g,'');
  const m=text.match(/^(?:(東京都|北海道|京都府|大阪府|[^\d]{2,3}県))?([^\d]+?[市区町村])([^\d]+?)(\d+(?:(?:丁目|番地|番|号|-)+\d+)*)(?:番地|番|号)?$/);
  if(!m)return null;const nums=m[4].replace(/丁目|番地|番|号/g,'-').replace(/-+$/,'');
  return {state:m[1]||'',city:m[2],street:m[3],number:nums,text:(m[1]||'')+m[2]+m[3]+nums,postcode:postal?postal[1].replace(/-/g,''):''};
}
function addressNumberText(value){return cleanAddressText(value).replace(/丁目|番地|番|号/g,'-').replace(/\s+/g,'').replace(/-+$/,'');}
function japaneseAddressMatch(a,r){
  if(r.country_code&&String(r.country_code).toLowerCase()!=='jp')return 0;
  const fields=[r.formatted,r.address_line1,r.address_line2,r.street,r.city,r.town,r.municipality,r.county,r.state,r.district,r.suburb,r.name];
  const area=fields.map(normalizePlace).join('|');if(!area.includes(normalizePlace(a.city))||!area.includes(normalizePlace(a.street)))return 0;
  if(a.state&&r.state&&!normalizePlace(r.state).includes(normalizePlace(a.state)))return 0;
  if(a.postcode&&r.postcode&&a.postcode!==String(r.postcode).replace(/\D/g,''))return 0;
  const exact=(v)=>{const text=addressNumberText(v),escaped=a.number.replace(/-/g,'\\-');return new RegExp('(?:^|[^0-9-])'+escaped+'(?![0-9-])').test(text);};
  const streetNumber=fields.some(v=>{const t=addressNumberText(v),i=t.indexOf(a.street);return i>=0&&exact(t.slice(i+a.street.length));});
  const splitNumber=exact(r.housenumber)||exact(r.house_number);
  const streetChome=fields.some(v=>{const t=addressNumberText(v),i=t.indexOf(a.street);return i>=0&&t.slice(i+a.street.length).match(/^\d+(?!\d)/)?.[0]===a.number.split('-')[0];});
  const parts=a.number.split('-');const splitChome=parts.length>=3&&streetChome&&addressNumberText(r.housenumber||r.house_number)===parts.slice(1).join('-');
  return streetNumber||splitNumber||splitChome?105:0;
}

// Coordinate input is explicit: never extract a map viewport from a shared URL.
function coordinateQuery(q){const m=String(q||'').normalize('NFKC').trim().match(/^([+-]?\d{1,2}\.\d+)\s*[,、]\s*([+-]?\d{1,3}\.\d+)$/);if(!m)return null;const lat=Number(m[1]),lon=Number(m[2]);if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;return {lat,lon,name:`座標指定 ${lat}, ${lon}`,formatted:'入力した緯度・経度（地図で位置を確認してください）',coordinateInput:true};}
const addressDataSource='Geolonia住所データ v2（デジタル庁ABRを加工、CC BY 4.0）';
function addressChome(n){const v=String(n||'').normalize('NFKC').replace(/丁目$/,'');if(/^\d+$/.test(v))return Number(v);const digits='〇一二三四五六七八九';if(v==='十')return 10;if(v.includes('十')){const [a,b]=v.split('十');if((!a||digits.includes(a))&&(!b||digits.includes(b)))return (a?digits.indexOf(a):1)*10+(b?digits.indexOf(b):0);}if(v.length===1&&digits.includes(v))return digits.indexOf(v);return NaN;}
function addressDataTown(a,data){const parts=a.number.split('-');if(parts.length<3)return null;const matches=(data||[]).filter(t=>normalizePlace(t.oaza_cho)===normalizePlace(a.street)&&!t.koaza&&Number(t.chome_n||addressChome(t.chome))===Number(parts[0]));return matches.length===1?matches[0]:null;}
function exactAddressDataRows(csv,a,kind){const lines=csv.split(/\r?\n/);const nums=kind==='地番'?['prc_num1','prc_num2','prc_num3']:['blk_num','rsdt_num','rsdt_num2'];const headerIndex=lines.findIndex(l=>{const h=l.trim().split(',');return nums.slice(0,2).every(k=>h.includes(k))&&h.includes('lng')&&h.includes('lat');});if(headerIndex<0||headerIndex>2)return [];const h=lines[headerIndex].trim().split(',');const target=a.number.split('-').slice(1);const result=[];for(const line of lines.slice(headerIndex+1)){const cells=line.trim().split(',');if(cells.length!==h.length)continue;const row=Object.fromEntries(h.map((k,i)=>[k,cells[i]]));const values=nums.map(k=>String(row[k]||'')).filter(Boolean);if(values.length!==target.length||!values.every((v,i)=>/^\d+$/.test(v)&&Number(v)===Number(target[i])))continue;if(!row.lat||!row.lng)continue;const lat=Number(row.lat),lon=Number(row.lng);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<20||lat>46||lon<122||lon>154)continue;result.push({lat,lon,name:a.text,formatted:a.text+' ・ '+kind+'の代表点 ・ '+addressDataSource,address_line2:kind+'の代表点（店舗入口ではありません）・ '+addressDataSource,country_code:'jp',addressData:true});}return result;}
async function addressDataFetch(url,range){const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),5000);try{const r=await fetch(url,{signal:ctl.signal,credentials:'omit',referrerPolicy:'no-referrer',...(range?{headers:{Range:`bytes=${range.start}-${range.start+range.length-1}`}}:{})});if(range){if(r.status!==206)throw Error('range not supported');const bytes=await r.arrayBuffer();if(bytes.byteLength!==range.length)throw Error('range length');return new TextDecoder().decode(bytes);}if(!r.ok)throw Error('address data '+r.status);return await r.json();}finally{clearTimeout(timer);}}
async function addressDataFallback(a,isCurrent=()=>true){if(!a?.state||a.number.split('-').length<3||!isCurrent())return [];const root='https://japanese-addresses-v2.geoloniamaps.com/api/ja/'+encodeURIComponent(a.state)+'/'+encodeURIComponent(a.city);try{const payload=await addressDataFetch(root+'.json');if(!isCurrent())return [];const town=addressDataTown(a,payload.data);if(!town)return [];const rows=[];for(const kind of (town.rsdt?['住居表示','地番']:['地番','住居表示'])){if(!isCurrent())return [];const range=town.csv_ranges?.[kind];if(!Number.isSafeInteger(range?.start)||range.start<0||!Number.isSafeInteger(range.length)||range.length<=0||range.length>300000)continue;try{const csv=await addressDataFetch(root+'-'+encodeURIComponent(kind)+'.txt',range);if(!isCurrent())return [];rows.push(...exactAddressDataRows(csv,a,kind));}catch{} }return rows.filter((x,i)=>!rows.slice(0,i).some(y=>Math.abs(x.lat-y.lat)<1e-6&&Math.abs(x.lon-y.lon)<1e-6)).slice(0,6);}catch{return [];}}

function placeNames(r){const raw=r.datasource?.raw||{};return [r.name,r.address_line1,raw.name,raw['name:ja'],raw['official_name'],raw['alt_name'],raw['name:en'],raw['short_name'],raw['brand'],raw['brand:ja']].flatMap(x=>String(x||'').split(';')).map(normalizePlace).filter(Boolean);}
function namedPlaceQuery(q){
  const text=String(q||'').trim().normalize('NFKC');
  // Split a municipality prefix only when there is a non-address suffix. Preserve the original query for geocoding.
  const m=text.match(/^((?:[^\s　]{1,8}[都道府県]\s*)?[^\s　]{1,12}?[市区町村])\s+(.+)$/)||text.match(/^((?:[^\s　]{1,8}[都道府県])?[^\s　]{1,8}?市)([^\s　\d].*)$/);
  if(m&&!/^[\d０-９]|丁目|番地|号$/.test(m[2]))return {area:m[1].trim(),name:m[2].trim()};
  return {area:'',name:text};
}
function areaMatch(area,r){if(!area)return true;const n=normalizePlace(area);const parts=[r.formatted,r.city,r.town,r.municipality,r.county,r.state,r.district,r.suburb].map(normalizePlace);return parts.some(p=>p.includes(n))||parts.join('').includes(n);}
function stationQuery(q){const tokens=String(q).trim().split(/[\s　]+/);const last=tokens.pop()||'';const match=last.match(/^(.+?)駅$/);return match?{base:match[1],target:normalizePlace(last),area:tokens.map(normalizePlace).filter(Boolean)}:null;}
function stationKind(r){const raw=r.datasource?.raw||{}, info=[r.category,...(Array.isArray(r.categories)?r.categories:[]),raw.railway,raw.public_transport,raw.amenity,raw.shop,raw.healthcare,raw.building].filter(Boolean).join(' ').toLowerCase();
  if(/healthcare|dentist|clinic|commercial|shop|catering|restaurant|hospital|bus_stop|public_transport\.bus|public_transport\.platform|subway_entrance|subway\.entrance|tram_stop|railway\.platform|\bplatform\b/.test(info))return -1;
  return /public_transport\.(train|subway|light_rail|monorail|tram)|railway[._ ](station|halt)|\b(station|halt|train|subway|monorail|light_rail)\b/.test(info)?1:0;
}
function matchPlace(q,r){
  const addressQuery=japaneseAddress(q);if(addressQuery)return japaneseAddressMatch(addressQuery,r);
  const target=normalizePlace(q), names=placeNames(r), address=normalizePlace(r.formatted), locality=[r.city,r.town,r.municipality,r.county,r.state,r.district,r.suburb].map(normalizePlace).filter(Boolean);
  const station=stationQuery(q);
  if(station){
    if(r.country_code&&String(r.country_code).toLowerCase()!=='jp')return 0;
    const kind=stationKind(r), base=normalizePlace(station.base);
    if(kind<0||!station.area.every(t=>address.includes(t)||locality.some(n=>n.includes(t))))return 0;
    if(names.includes(station.target))return kind===1?110:100;
    if(kind===1&&names.includes(base))return 108;
    return 0;
  }
  const named=namedPlaceQuery(q);if(named.area&&areaMatch(named.area,r)){const n=normalizePlace(named.name);if(names.includes(n))return 100;if(names.some(v=>v.includes(n)))return 85;}
  if(names.includes(target))return 100;
  if(names.some(n=>n.includes(target)))return 85;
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
function displayName(q,r){const raw=r.datasource?.raw||{};const name=String(raw['name:ja']||r.name||r.address_line1||shortName(r.formatted)||'指定地点');const station=stationQuery(q);if(station&&matchPlace(q,r)>=100)return station.base+'駅';return r.coordinateInput?'座標 '+r.lat+' / '+r.lon:r.addressData?r.name+'（住所代表点・Geolonia）':shortName(name);}
function placesRows(data){if(Array.isArray(data?.results))return data.results;return (data?.features||[]).map(f=>{const p=f.properties||{},c=f.geometry?.coordinates||[];return {...p,lat:p.lat??c[1],lon:p.lon??c[0]};});}
async function stationFallback(q,params,ref,rows,isCurrent){
  const station=stationQuery(q);if(!station)return rows;
  // Search station POIs by their stored name, independent of the address geocoder.
  const base=station.base, normalized=normalizePlace(base);
  const anchors=rows.filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&placeNames(r).some(n=>n.includes(normalized)));
  const anchor=anchors[0]||ref;
  const bias=anchor?`proximity:${anchor.lon},${anchor.lat}`:undefined;
  const categories='public_transport.train,public_transport.subway,public_transport.light_rail,public_transport.monorail,public_transport.tram';
  const p={categories,name:base,lang:'ja',limit:30,filter:'rect:122,24,146,46'};if(bias)p.bias=bias;
  let lastError=null, successful=false;
  try{const data=await request('places',p,'v2');successful=true;if(!isCurrent())return rows;rows=rows.concat(placesRows(data));}catch(e){lastError=e;}
  if(!isCurrent()||rankPlaces(q,rows).length)return rows;
  // Some station records expose only a localized alias; try nearby transit POIs without a name filter.
  if(anchor){try{const data=await request('places',{categories,lang:'ja',limit:80,filter:`circle:${anchor.lon},${anchor.lat},5000`,bias},'v2');successful=true;if(!isCurrent())return rows;rows=rows.concat(placesRows(data));}catch(e){lastError=e;}}
  if(!isCurrent()||rankPlaces(q,rows).length)return rows;
  // Additional geocoding spelling for datasets omitting the station suffix.
  try{const data=await request('geocode/search',{...params,text:[...station.area,base].join(' '),type:'amenity'});successful=true;if(!isCurrent())return rows;rows=rows.concat(data.results||[]);}catch(e){lastError=e;}
  if(!successful&&lastError)throw lastError;
  return rows;
}
// Shared, bounded, user-triggered location lookup. No background polling or new provider/key.
async function lookupPlaces(q,ref=null,isCurrent=()=>true){
  const coordinate=coordinateQuery(q);if(coordinate)return isCurrent()?[coordinate]:[];
  const address=japaneseAddress(q);const query=address?.text||q;
  const params={text:query,lang:'ja',limit:20,filter:'countrycode:jp',format:'json'};
  if(ref&&Number.isFinite(ref.lat)&&Number.isFinite(ref.lon))params.bias=`proximity:${ref.lon},${ref.lat}`;
  let rows=[],lastError=null,success=false;
  async function append(path,p,version='v1'){
    if(!isCurrent())return;
    try{const d=await request(path,p,version);if(!isCurrent())return;success=true;rows.push(...placesRows(d));}catch(e){lastError=e;}
  }
  await append('geocode/search',params);if(!isCurrent())return [];
  let ranked=rankPlaces(q,rows);if(ranked.length>=2||(address&&ranked.length))return ranked;
  await append('geocode/autocomplete',params);if(!isCurrent())return [];
  ranked=rankPlaces(q,rows);
  if(address){
    if(!ranked.length){const {text,...common}=params;const structured={...common,city:address.city,street:address.street,housenumber:address.number};if(address.state)structured.state=address.state;await append('geocode/search',structured);if(!isCurrent())return [];ranked=rankPlaces(q,rows);}
    if(!ranked.length){ranked=await addressDataFallback(address,isCurrent);if(!isCurrent())return [];}
    if(!ranked.length&&!success&&lastError)throw lastError;return ranked;
  }
  if(stationQuery(q)){
    if(!ranked.length){rows=await stationFallback(q,params,ref,rows,isCurrent);if(!isCurrent())return [];ranked=rankPlaces(q,rows);}
    return ranked;
  }
  if(!ranked.length){
    const named=namedPlaceQuery(q);
    // Prefer exact or partial store names; never replace an unknown shop with a random nearby shop.
    if(named.name.length>=2&&!/\d|丁目|番地/.test(named.name)){
      const p={categories:'catering,commercial,service,leisure,tourism,healthcare,education,entertainment,accommodation',name:named.name,lang:'ja',limit:30,filter:'rect:122,20,154,46'};
      if(params.bias)p.bias=params.bias;
      const before=rows.length;await append('places',p,'v2');if(!isCurrent())return [];
      // Search results must match both the facility name and the explicitly requested municipality, if given.
      const namedRows=rows.slice(before).filter(r=>(!r.country_code||String(r.country_code).toLowerCase()==='jp')&&areaMatch(named.area,r)&&placeNames(r).some(n=>n.includes(normalizePlace(named.name))));
      ranked=rankPlaces(q,namedRows);
    }
  }
  if(!ranked.length&&!success&&lastError)throw lastError;
  return ranked;
}
function appendPlaceFallback(el,q){
  const tip=document.createElement('p');tip.className='tiny muted';tip.textContent=japaneseAddress(q)?'番地まで一致する地点が見つかりません。別の地図で位置を確認し、地図上から指定してください。':'店名が登録されていない場合は、住所で検索するか、地図上の位置を指定してください。';
  const a=document.createElement('a');a.textContent='別の地図で店名・住所を確認（外部サイト）';a.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q);a.target='_blank';a.rel='noopener noreferrer';a.className='tiny';
  const help=document.createElement('p');help.className='tiny muted';help.textContent='Googleマップで目的地を右クリックして緯度・経度をコピーし、この検索欄に「34.123456, 137.123456」の形式で貼り付けても指定できます。スマホでは地図上の地点を長押しして座標を確認してください。';el.append(tip,a,help);const adr=japaneseAddress(q);if(adr?.state&&adr.number.split('-').length>=3&&!$('setup').hidden){const b=document.createElement('button');b.type='button';b.textContent='丁目周辺を地図で確認（番地未確定）';b.onclick=async()=>{b.disabled=true;const before=b.textContent;b.textContent='周辺を取得中…';try{const root='https://japanese-addresses-v2.geoloniamaps.com/api/ja/'+encodeURIComponent(adr.state)+'/'+encodeURIComponent(adr.city)+'.json';const data=await addressDataFetch(root);const t=addressDataTown(adr,data.data);const pt=t?.point;if(!b.isConnected||$('setup').hidden||!Array.isArray(pt)||!Number.isFinite(pt[0])||!Number.isFinite(pt[1]))throw Error('no town');if(!map)initMap();if(!map)throw Error('no map');map.setView([pt[1],pt[0]],17);$('mapHint').textContent='丁目の代表点です。目的地の正確な位置を確認してから指定してください。';$('mapFrame').scrollIntoView({block:'center'});b.textContent=before;}catch{b.textContent='丁目の位置を取得できませんでした（再試行）';}finally{b.disabled=false;}};el.append(b);}el.hidden=false;
}
async function search(type){
  const q=$(type+'Query').value.trim(),epoch=++searches[type];
  const isCurrent=()=>epoch===searches[type];
  if(!q){searchMessage(type,'地名を入力してください。');return}if(!key&&!coordinateQuery(q)){searchMessage(type,'地図設定でAPIキーを入力するか、地図をタップしてください。');return}
  searchMessage(type,'検索中…');
  const opposite=points[type==='goal'?'start':'goal'];const center=map?.getCenter();const ref=opposite|| (center?{lat:center.lat,lon:center.lng}:null);
  try{
    const results=await lookupPlaces(q,ref,isCurrent);if(!isCurrent())return;
    if(!results.length){searchMessage(type,stationQuery(q)?'該当する駅を確認できませんでした。都道府県・市名を空白で区切って追加してください。':'一致する施設が見つかりませんでした。');appendPlaceFallback($(type+'Results'),q);return}
    const box=$(type+'Results');box.replaceChildren();for(const r of results){const b=document.createElement('button');const label=displayName(q,r);const main=document.createElement('strong');main.textContent=label;const detail=document.createElement('small');detail.textContent=r.address_line2||r.formatted||'';b.append(main);if(detail.textContent&&detail.textContent!==label)b.append(detail);b.onclick=()=>{setPoint(type,r.lat,r.lon,label,r.formatted);fitPoints()};box.append(b)}box.hidden=false;
  }catch(e){if(isCurrent())searchMessage(type,e.message==='HTTP 401'?(publishedMapKey?'地図サービスの認証に失敗しました。運営者にお知らせください。':'APIキーが認証されませんでした。地図設定を確認してください。'):'検索できませんでした。通信状況を確認するか、地図から指定してください。')}
}
async function getRoute(){if(journeyMode()!=='destination')return prepareOtherJourney();if(!key){$('routeStatus').textContent='徒歩ルート検索には地図設定でAPIキーが必要です。';return}if(!points.start||!points.goal)return;invalidateRoute();const epoch=++routeEpoch;const a=points.start,b=points.goal;$('routeBtn').disabled=true;$('routeBtn').textContent='検索中…';$('routeStatus').textContent='';try{const data=await request('routing',{waypoints:`${a.lat},${a.lon}|${b.lat},${b.lon}`,mode:'walk',format:'geojson',units:'metric'});if(epoch!==routeEpoch)return;const f=data.features?.[0];if(!f?.geometry||!Number.isFinite(f.properties?.distance)||!Number.isFinite(f.properties?.time))throw Error('no route');if(map)showRoute(f);pick(null);route={distance:f.properties.distance,time:f.properties.time,geometry:f.geometry};baseRoute=route;updateSpotButton();$('routeInfo').textContent=`徒歩ルート：約 ${(route.distance/1000).toFixed(2)} km ・ 約 ${Math.ceil(route.time/60)} 分`;$('routeInfo').hidden=false;$('routeStatus').textContent='地図情報による推定値です。現地の安全・通行状況を優先してください。';}catch(e){if(epoch===routeEpoch)$('routeStatus').textContent='徒歩ルートを取得できませんでした。地点・APIキー・通信状況をご確認ください。';}finally{if(epoch===routeEpoch){$('routeBtn').textContent='徒歩ルートを確認する';updateButtons()}}}
function locate(){if(!navigator.geolocation){$('mapHint').textContent='位置情報が利用できません。地図から指定してください。';return}$('locateBtn').disabled=true;$('mapHint').textContent='現在地を取得中…';navigator.geolocation.getCurrentPosition(p=>{setPoint('start',p.coords.latitude,p.coords.longitude,'現在地');fitPoints();$('locateBtn').disabled=false;},()=>{$('mapHint').textContent='現在地を取得できません。HTTPS・位置情報の許可をご確認ください。';$('locateBtn').disabled=false},{enableHighAccuracy:true,timeout:12000,maximumAge:0})}
function syncFields(){syncJourneyUI();$('detourValue').textContent=$('detour').value+' m';$('timeWrap').hidden=$('goalRule').value!=='timed';const distanceMode=$('routeMode').value==='distance';$('distanceWrap').hidden=false;$('targetKm').required=distanceMode;$('distanceHelp').textContent=distanceMode?'入力した総距離に近い徒歩ルートを最大3件提案します。距離を変更したら探索スポットを再検索してください。':'距離を入力すると距離指定モードに切り替わります。出発からゴールまでの総距離です。';}
function savedPlan(){return {schema:1,createdAt:new Date().toISOString(),points:JSON.parse(JSON.stringify(points)),route,baseRoute,routeOptions,selectedRouteId,spots:spotSelection,spotMeta:spotMeta?{...spotMeta,candidateCount:spotCandidates.length}:null,settings:Object.fromEntries(fields.map(f=>[f,$(f).value])),categories:[...$('categories').querySelectorAll('input:checked')].map(x=>x.value)}}
function savePlan(){if(!points.start||!points.goal||$('saveBtn').disabled)return;if($('goalRule').value==='timed'&&!$('timeLimit').checkValidity()){$('timeLimit').reportValidity();return}const plan=savedPlan();const stored=store.set('yorimichi.plan',JSON.stringify(plan));const el=$('summaryBody');el.replaceChildren();const rows=[['スタート',points.start.name],['散策モード',journeyModeLabel(journeyMode())],['ゴール',journeyMode()==='free'?'設定なし':points.goal.name],['探索方式',$('explore').selectedOptions[0].textContent],['難易度',$('difficulty').selectedOptions[0].textContent],['発見数の目安',$('count').value+' 個'],['寄り道の許容範囲',$('detour').value+' m'],['ルートの選び方',journeyMode()==='free'?'指定なし':journeyMode()==='loop'?`希望 ${$('loopKm').value} km`:$('routeMode').value==='distance'?`希望 ${$('targetKm').value} km`:'スタイルから選択'],['選択ルート',routeOptions.find(o=>o.id===selectedRouteId)?.title||'基準ルート'],['徒歩ルート',route?journeyRouteLabel(route):'未取得'],['探索候補',spotSelection.length+' 件'],['保存先',stored?'このブラウザ':'一時表示のみ（保存不可）']];for(const [k,v] of rows){const row=document.createElement('div');row.className='summaryrow';const small=document.createElement('small');small.textContent=k;row.append(small,document.createTextNode(v));el.append(row)}screen('summary')}
function restore(plan){try{const p=plan||JSON.parse(store.get('yorimichi.plan'));if(p?.schema!==1)return;$('journeyMode').value=['loop','free'].includes(p.settings?.journeyMode)?p.settings.journeyMode:'destination';points={start:null,goal:null};syncJourneyUI();for(const type of ['start','goal']){const pt=p.points?.[type];if(pt&&Number.isFinite(pt.lat)&&Number.isFinite(pt.lon))setPoint(type,pt.lat,pt.lon,pt.name,pt.address||pt.name)}$('photoDifficulty').value=photoDifficulty(p.settings?.photoDifficulty);for(const f of fields){if(p.settings?.[f]!=null)$(f).value=f==='explore'?'all':f==='goalRule'?'arrival':p.settings[f]}if(Array.isArray(p.categories))for(const cb of $('categories').querySelectorAll('input'))cb.checked=p.categories.includes(cb.value);syncFields();if(points.start&&points.goal&&validRoute(p.route)){route=p.route;baseRoute=validRoute(p.baseRoute)?p.baseRoute:route;$('routeInfo').textContent=journeyRouteLabel(route);$('routeInfo').hidden=false;if(Array.isArray(p.spots)&&p.spotMeta){spotSelection=p.spots.filter(x=>Number.isFinite(x.lat)&&Number.isFinite(x.lon)&&typeof x.name==='string'&&spotLabels[x.group]);spotMeta=p.spotMeta;renderSpots();$('spotStatus').textContent='保存した探索候補です。必要に応じて再検索してください。';}if(Array.isArray(p.routeOptions)){routeOptions=p.routeOptions.filter(o=>(['base','recommend','adventure'].includes(o.id)||/^distance[1-3]$/.test(o.id))&&validRoute(o.route)&&Array.isArray(o.spots)&&o.spots.every(validSpot));if(routeOptions.some(o=>o.id===p.selectedRouteId)){selectedRouteId=p.selectedRouteId;chooseRoute(selectedRouteId);}else routeOptions=[];}pick(null);if(map)showRoute({type:'Feature',geometry:route.geometry,properties:{}},false);}}catch{}}
$('homeBtn').onclick=$('summaryHome').onclick=()=>{if(game&&!exitGame())return;screen('home');};$('newBtn').onclick=()=>{screen('setup');if(routeLayer)fitRoute();else fitPoints()};$('editBtn').onclick=()=>screen('setup');$('pickStart').onclick=()=>pick('start');$('pickGoal').onclick=()=>pick('goal');$('locateBtn').onclick=locate;$('routeBtn').onclick=getRoute;$('saveBtn').onclick=savePlan;$('detour').oninput=$('goalRule').onchange=syncFields;
$('coordBtn').onclick=()=>{if(!$('lat').value.trim()||!$('lon').value.trim()||!$('lat').checkValidity()||!$('lon').checkValidity()){$('mapHint').textContent='有効な緯度・経度を入力してください。';return}const lat=Number($('lat').value),lon=Number($('lon').value);if(Math.abs(lat)>90||Math.abs(lon)>180){$('mapHint').textContent='緯度は±90、経度は±180の範囲で指定してください。';return}if(!active){$('mapHint').textContent='出発地点かゴールを選んでください。';return}setPoint(active,lat,lon);fitPoints()};
for(const b of document.querySelectorAll('[data-search]'))b.onclick=()=>search(b.dataset.search);for(const type of ['start','goal']){$(type+'Query').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search(type)}});$(type+'Query').addEventListener('input',()=>{searches[type]++;$(type+'Results').hidden=true;$(type+'Results').replaceChildren();if(points[type]){points[type]=null;renderPoint(type);syncJourneyGoal();invalidateRoute();refreshMarkers();pick(type);updateButtons();}});}
$('settingsBtn').onclick=()=>{const managed=!!publishedMapKey;$('managedMapInfo').hidden=!managed;$('manualMapSettings').hidden=managed;$('apiKey').value=managed?'':key;$('keyStatus').textContent='';$('settings').showModal()};$('saveKey').onclick=()=>{if(publishedMapKey)return;const v=$('apiKey').value.trim();if(!v){$('keyStatus').textContent='APIキーを入力してください。';return}key=v;const ok=store.set('yorimichi.apiKey',key);invalidateRoute();searches.start++;searches.goal++;setTiles();updateButtons();$('keyStatus').textContent=ok?'保存しました。':'このセッション内のみ利用できます。';$('settings').close()};$('clearKey').onclick=()=>{if(publishedMapKey)return;key='';store.remove('yorimichi.apiKey');$('apiKey').value='';invalidateRoute();searches.start++;searches.goal++;setTiles();updateButtons();$('keyStatus').textContent='削除しました。'};
$('mapStyle').value=mapStyle;$('mapStyle').onchange=()=>{const v=$('mapStyle').value;if(!mapStyles.includes(v))return;mapStyle=v;store.set('yorimichi.mapStyle',v);setTiles()};$('expandMap').onclick=()=>expandMap(!mapExpanded);$('fitMap').onclick=()=>routeLayer?fitRoute():fitPoints();document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mapExpanded)expandMap(false)});
// v0.2.0: route corridor discovery (no invented locations)
const spotGroups={art:['tourism.attraction.artwork'],history:['tourism.sights.building','tourism.sights.memorial','tourism.sights.archaeological_site','tourism.sights.castle','tourism.sights.ruines','tourism.sights.tower'],nature:['leisure.park','tourism.attraction.viewpoint'],religion:['tourism.sights.place_of_worship'],odd:['tourism.attraction.clock','tourism.attraction.fountain','tourism.sights.memorial.locomotive','tourism.sights.memorial.railway_car','tourism.sights.memorial.aircraft','tourism.sights.memorial.ship','tourism.sights.lighthouse','tourism.sights.windmill']};
const spotLabels={art:'街のアート',history:'歴史の手がかり',nature:'緑・風景',religion:'祈りの場所',odd:'ちょっと珍しいもの'};
let spotEpoch=0,spotBusy=false,spotLayer=null,spotCandidates=[],spotSelection=[],spotMeta=null,spotLabelLayer=null,spotVisuals=[];
const rad=Math.PI/180;
function meters(a,b){const dLat=(b[1]-a[1])*rad,dLon=(b[0]-a[0])*rad;const h=Math.sin(dLat/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin(dLon/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));}
function routeSegments(geometry){const lines=geometry?.type==='LineString'?[geometry.coordinates]:geometry?.type==='MultiLineString'?geometry.coordinates:[];let total=0;const segments=[];for(const line of lines){for(let i=1;i<line.length;i++){const a=line[i-1],b=line[i];if(!a||!b||!a.slice(0,2).every(Number.isFinite)||!b.slice(0,2).every(Number.isFinite))continue;const len=meters(a,b);if(len>0){segments.push({a,b,len,offset:total});total+=len;}}}return {segments,total};}
function corridorPosition(p,path){if(path.center){return {distance:meters(p,path.center),along:meters(p,path.center)};}let best={distance:Infinity,along:0};for(const s of path.segments){const scale=Math.cos(p[1]*rad)*111195;const ax=(s.a[0]-p[0])*scale,ay=(s.a[1]-p[1])*111195,bx=(s.b[0]-p[0])*scale,by=(s.b[1]-p[1])*111195;const dx=bx-ax,dy=by-ay;const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));const d=Math.hypot(ax+t*dx,ay+t*dy);if(d<best.distance)best={distance:d,along:s.offset+t*s.len};}return best;}
function corridorSamples(path,detour){const n=Math.min(12,Math.max(1,Math.ceil(path.total/900)));const spacing=path.total/n;const radius=Math.ceil(detour+spacing/2+30);return Array.from({length:n},(_,i)=>{const at=(i+.5)*spacing;const s=path.segments.find(s=>at<=s.offset+s.len)||path.segments.at(-1);const t=(at-s.offset)/s.len;return {lon:s.a[0]+(s.b[0]-s.a[0])*t,lat:s.a[1]+(s.b[1]-s.a[1])*t,radius};});}
function categoryMatch(c,k){return c===k||c.startsWith(k+'.');}
function classifySpot(cats,enabled){return ['odd','art','history','religion','nature'].find(g=>enabled.includes(g)&&cats.some(c=>spotGroups[g].some(k=>categoryMatch(c,k))));}
function spotType(cats,group){const has=k=>cats.some(c=>categoryMatch(c,k));const pairs=[['tourism.attraction.artwork.mural','壁画'],['tourism.attraction.artwork.statue','銅像・像'],['tourism.attraction.artwork.sculpture','彫刻'],['tourism.attraction.artwork','アート作品'],['tourism.attraction.clock','時計'],['tourism.attraction.fountain','噴水'],['tourism.sights.memorial.locomotive','機関車の記念物'],['tourism.sights.memorial.railway_car','鉄道車両の記念物'],['tourism.sights.memorial.aircraft','航空機の記念物'],['tourism.sights.memorial.ship','船の記念物'],['tourism.sights.place_of_worship.shrine','神社'],['tourism.sights.place_of_worship.temple','寺院'],['tourism.sights.place_of_worship','礼拝施設'],['tourism.sights.memorial','記念碑・記念物'],['tourism.sights.archaeological_site','遺跡'],['tourism.sights.building','建築物'],['tourism.attraction.viewpoint','展望地点'],['leisure.park','公園・庭園']];return pairs.find(([k])=>has(k))?.[1]||spotLabels[group];}
// v0.9.1: map evidence, not invented landmarks. A high-confidence puzzle needs an exact linked item and a reference photo.
function legacySpotName(s){return typeof s.name==='string'&&!s.name.includes('名称未登録')?s.name:'';}
function spotQuality(type,name){const specific=['壁画','銅像・像','彫刻','時計','噴水','機関車の記念物','鉄道車両の記念物','航空機の記念物','船の記念物','記念碑・記念物'];if(specific.includes(type))return 'medium';if(!name)return 'excluded';if(['神社','寺院','礼拝施設','建築物','アート作品','遺跡','展望地点','公園・庭園'].includes(type))return 'low';return 'excluded';}
function qualityLabel(s){return ({high:'資料付きの謎解き',medium:'対象指定の写真',low:'場所で自由撮影',excluded:'資料不足'})[s.quality||spotQuality(s.type,legacySpotName(s))]||'資料不足';}
function spotWikiId(r){const q=r.wiki_and_media?.wikidata||r.datasource?.raw?.wikidata;return typeof q==='string'&&/^Q[1-9][0-9]{0,14}$/.test(q)?q:'';}
function spotWikiJa(r){const w=r.wiki_and_media?.wikipedia||r.datasource?.raw?.wikipedia;return typeof w==='string'&&w.startsWith('ja:')?w.slice(3,220):'';}
async function evidenceJSON(base,params){const u=new URL(base);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),6500);try{const res=await fetch(u,{signal:ac.signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!res.ok)throw Error('資料取得失敗');return await res.json();}finally{clearTimeout(timer);}}
function cleanEvidenceText(t,n=240){return String(t||'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim().slice(0,n);}
function safeCommonsURL(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='upload.wikimedia.org'?u.href:'';}catch{return '';}}
async function enrichOneSpot(s){
  if(!s.wikiId&&s.placeId){try{const d=await request('place-details',{id:s.placeId},'v2');const p=d.features?.find(f=>f.properties?.feature_type==='details')?.properties;if(p){s.wikiId=spotWikiId(p);s.wikiJa=spotWikiJa(p)||s.wikiJa;}}catch{}}
  if(!s.wikiId)return;
  const data=await evidenceJSON('https://www.wikidata.org/w/api.php',{action:'wbgetentities',ids:s.wikiId,props:'claims|descriptions|sitelinks',languages:'ja',sitefilter:'jawiki',format:'json',origin:'*'});
  const e=data.entities?.[s.wikiId];if(!e||e.missing!==undefined)return;
  const vals=(p)=>(e.claims?.[p]||[]).filter(c=>c.rank!=='deprecated').map(c=>c.mainsnak?.datavalue?.value);
  const close=vals('P625').some(p=>p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&meters([p.longitude,p.latitude],[s.lon,s.lat])<=100);
  if(!close)return; // even a linked item can refer to something else, e.g. a person depicted by a statue
  s.description=cleanEvidenceText(e.descriptions?.ja?.value);s.wikiJa=cleanEvidenceText(e.sitelinks?.jawiki?.title||s.wikiJa,200);s.linkVerified=true;
  const file=vals('P18').find(v=>typeof v==='string'&&v.length<240&&/\.(jpe?g|png|webp)$/i.test(v));
  if(file){try{const c=await evidenceJSON('https://commons.wikimedia.org/w/api.php',{action:'query',titles:'File:'+file,prop:'imageinfo',iiprop:'url|extmetadata',iiurlwidth:'480',format:'json',origin:'*'});const info=Object.values(c.query?.pages||{})[0]?.imageinfo?.[0],m=info?.extmetadata||{};const license=cleanEvidenceText(m.LicenseShortName?.value,80),artist=cleanEvidenceText(m.Artist?.value,150),url=safeCommonsURL(info?.thumburl);if(url&&artist&&/^(CC BY(?:-SA)? [1-4]\.0|CC0(?: 1\.0)?|Public domain)$/i.test(license)){s.reference={url,file,artist,license};}}catch{}}
  if(s.quality==='medium'&&s.named&&s.description&&s.reference){s.quality='high';s.score+=100;}
}
async function enrichSpotCandidates(pool,epoch){const chosen=pool.filter(s=>s.named&&(s.placeId||s.wikiId)).slice(0,6);for(let i=0;i<chosen.length;i+=3){if(epoch!==spotEpoch)return;await Promise.allSettled(chosen.slice(i,i+3).map(enrichOneSpot));}pool.sort((a,b)=>b.score-a.score||a.distance-b.distance||a.id.localeCompare(b.id));}
function appendSpotEvidence(card,s,full){const box=document.createElement('div');box.className='spot-evidence';box.append(gameText('p',qualityLabel(s)+'｜地図登録情報','tiny muted'));const link=(label,url)=>{const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=label;box.append(a);};if(full&&s.description)box.append(gameText('p',s.description));if(s.reference&&safeCommonsURL(s.reference.url)&&typeof s.reference.file==='string'){const img=document.createElement('img');img.src=s.reference.url;img.alt='関連資料の参考写真（撮影時期・外観は現地と異なる場合があります）';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();box.append(img,gameText('p',`${s.reference.artist} / ${s.reference.license}`,'tiny muted'));link('写真の出典・ライセンス','https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(s.reference.file));}if(full){if(s.wikiJa)link('Wikipediaで歴史・由来を読む','https://ja.wikipedia.org/wiki/'+encodeURIComponent(s.wikiJa));if(s.linkVerified&&/^Q[1-9][0-9]{0,14}$/.test(s.wikiId||''))link('Wikidataの資料','https://www.wikidata.org/wiki/'+s.wikiId);if(!s.description&&!s.wikiJa)box.append(gameText('p','歴史・由来を確認できる資料は未取得です。','tiny muted'));}box.append(gameText('p','現存・立入・撮影可否は現地で確認してください。','tiny muted'));card.append(box);}

function buildCandidates(rows,path,detour,enabled,endpoints){const candidates=[];const seen=new Set();for(const r of rows){if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon)||Math.abs(r.lat)>90||Math.abs(r.lon)>180)continue;const cats=Array.isArray(r.categories)?r.categories.filter(c=>typeof c==='string'):[];const group=classifySpot(cats,enabled);if(!group)continue;const raw=r.datasource?.raw||{};const access=String(raw.access||r.access||'').toLowerCase();if(/^(private|no|customers|permit|members|delivery|restricted|military)$/.test(access)||raw.military||cats.some(c=>/^(military|building\.residential)/.test(c)))continue;const p=[r.lon,r.lat];if(endpoints.some(e=>meters(p,[e.lon,e.lat])<45))continue;const pos=corridorPosition(p,path);if(pos.distance>detour)continue;const name=String(raw['name:ja']||r.name||raw.name||'').trim();const type=spotType(cats,group);const id=String(r.place_id||r.datasource?.raw?.osm_id&&`${raw.osm_type||''}:${raw.osm_id}`||`${r.lat.toFixed(5)},${r.lon.toFixed(5)}:${type}`);if(seen.has(id))continue;seen.add(id);const priority={odd:5,art:5,history:4,religion:3,nature:2}[group];candidates.push({id,lat:r.lat,lon:r.lon,name:name||type+'（名称未登録）',type,group,distance:Math.round(pos.distance),along:pos.along,score:priority*20+(name?8:0)-pos.distance/Math.max(1,detour)*30,source:'Geoapify',categories:cats,placeId:typeof r.place_id==='string'?r.place_id:'',named:!!name,quality:spotQuality(type,name),wikiId:spotWikiId(r),wikiJa:spotWikiJa(r)});}return candidates.filter(s=>s.quality!=='excluded').map(s=>({...s,score:s.score+(s.quality==='medium'?100:0)})).sort((a,b)=>b.score-a.score||a.distance-b.distance||a.id.localeCompare(b.id));}
function selectSpots(candidates,count,total){const chosen=[];const remaining=candidates.slice();while(chosen.length<count&&remaining.length){let best=-Infinity,index=-1;for(let i=0;i<remaining.length;i++){const s=remaining[i];if(chosen.some(c=>meters([s.lon,s.lat],[c.lon,c.lat])<30))continue;const spacing=chosen.length?Math.min(...chosen.map(c=>Math.abs(c.along-s.along))):total;const diversity=chosen.some(c=>c.group===s.group)?0:12;const score=s.score+diversity+Math.min(25,spacing/Math.max(100,total/count)*18);if(score>best){best=score;index=i;}}if(index<0)break;chosen.push(remaining.splice(index,1)[0]);}return chosen.sort((a,b)=>a.along-b.along);}
function clearSpotLayer(){if(map){if(spotLayer)map.removeLayer(spotLayer);if(spotLabelLayer)map.removeLayer(spotLabelLayer);}spotLayer=null;spotLabelLayer=null;spotVisuals=[];$('mapSpotCount').textContent='探索候補';}
function invalidateSpots(message=''){resetRouteOptions();spotEpoch++;spotBusy=false;spotCandidates=[];spotSelection=[];spotMeta=null;clearSpotLayer();$('spotList').replaceChildren();$('spotDebug').replaceChildren();$('spotDetails').open=false;$('spotDetails').hidden=true;$('spotStats').hidden=true;$('spotStatus').textContent=message;updateSpotButton();}
function updateSpotButton(){const b=$('spotBtn');if(!b)return;b.disabled=!route||!key||spotBusy||optionBusy;b.textContent=spotBusy?'探索スポットを検索中…':'探索スポットを探す';}
function renderSpots(autoFit=true){const list=$('spotList'),debug=$('spotDebug');list.replaceChildren();debug.replaceChildren();$('spotStats').hidden=false;$('spotStats').textContent=`選定 ${spotSelection.length} / ${$('count').value} 件　｜　検索候補 ${spotMeta?.candidateCount??spotCandidates.length} 件`;const reveal=false;for(const [i,s] of spotSelection.entries()){const row=document.createElement('button');row.type='button';row.className='spot-row spot-row-button';row.setAttribute('aria-label',`スポット${i+1}の探索範囲を地図で見る`);row.onclick=()=>focusSpot(i);const num=document.createElement('span');num.className='spot-number';num.textContent=String(i+1).padStart(2,'0');const text=document.createElement('div');const title=document.createElement('strong');title.textContent=reveal?s.name:'秘密のスポット '+(i+1);const detail=document.createElement('small');detail.textContent=`${qualityLabel(s)} ・ ${spotLabels[s.group]} ・ ${selectedRouteId?"選択ルート":"基準ルート"}から約${selectedRouteId?(s.routeDistance??s.distance):s.distance}m`;text.append(title,detail);const arrow=document.createElement('span');arrow.className='spot-row-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent='›';row.append(num,text,arrow);list.append(row);const d=document.createElement('div');d.className='spot-debug-row';d.textContent=`${i+1}. ${s.name}｜${s.type}｜${qualityLabel(s)}｜${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}`;debug.append(d);}$('spotDetails').hidden=!spotSelection.length;renderSpotMap();if(autoFit&&map&&routeLayer&&spotSelection.length)fitRoute();}
// Place number badges independently of the circles. This preserves every area's location
// even when circles overlap; leaders connect displaced numbers to their own area centers.
function spotLabelPositions(centers,obstacles,size){
  const used=obstacles.slice(),out=[];
  const inside=p=>p.x>=18&&p.y>=18&&p.x<=size.x-18&&p.y<=size.y-18;
  const free=p=>used.every(q=>Math.hypot(p.x-q.x,p.y-q.y)>= (q.gap||34));
  for(const c of centers){
    if(!inside(c)){out.push(c);continue;}
    const choices=[c];
    for(let r=36;r<=180;r+=18){for(let k=0;k<16;k++){const a=k*Math.PI/8;choices.push({x:c.x+Math.cos(a)*r,y:c.y+Math.sin(a)*r});}}
    let p=choices.find(p=>inside(p)&&free(p));
    if(!p){for(let y=18;y<=size.y-18&&!p;y+=34)for(let x=18;x<=size.x-18;x+=34)if(free({x,y})){p={x,y};break;}}
    p=p||c;used.push(p);out.push(p);
  }
  return out;
}
function layoutSpotLabels(){
  if(!map||!spotLabelLayer||!spotVisuals.length)return;
  const centers=spotVisuals.map(v=>map.latLngToContainerPoint(v.center));
  const obstacles=Object.values(points).filter(Boolean).map(p=>{const q=map.latLngToContainerPoint([p.lat,p.lon]);return {x:q.x,y:q.y-22,gap:44};});
  const positions=spotLabelPositions(centers,obstacles,map.getSize());
  spotVisuals.forEach((v,i)=>{const p=positions[i],c=centers[i];const loc=map.containerPointToLatLng(L.point(p.x,p.y));v.marker.setLatLng(loc);v.leader.setLatLngs(Math.hypot(p.x-c.x,p.y-c.y)>5?[v.center,loc]:[]);});
}
function renderSpotMap(){
  clearSpotLayer();if(!map||!window.L)return;
  if(game){renderGameSpots();return;}
  if(!spotSelection.length)return;
  const reveal=$('spotDetails').open;
  spotLayer=L.featureGroup().addTo(map);spotLabelLayer=L.layerGroup().addTo(map);
  for(const [i,s] of spotSelection.entries()){
    const number=String(i+1).padStart(2,'0');
    // Use only the existing obfuscated center in secret mode, never the exact POI.
    const center=reveal?[s.lat,s.lon]:[s.lat+((i%2)?1:-1)*.00038,s.lon+((i%3)-1)*.00038];
    const area=reveal?L.circleMarker(center,{radius:5,color:'#9f7941',weight:2,fillColor:'#fff',fillOpacity:1,interactive:false}):L.circle(center,{radius:130,color:'#ad864d',weight:1.5,dashArray:'5 4',fillColor:'#d9bd85',fillOpacity:.12,interactive:false});
    area.addTo(spotLayer);
    const leader=L.polyline([],{color:'#87652f',weight:1.5,opacity:.9,interactive:false}).addTo(spotLabelLayer);
    const title=reveal?s.name:`秘密のスポット ${i+1}`;
    const marker=L.marker(center,{icon:L.divIcon({className:'spot-pin-wrap',html:`<span class="spot-pin">${number}</span>`,iconSize:[32,32],iconAnchor:[16,16]}),title,alt:title,zIndexOffset:800,bubblingMouseEvents:false}).addTo(spotLabelLayer);
    const popup=document.createElement('div');popup.textContent=title;marker.bindPopup(popup,{autoPan:false});
    spotVisuals.push({center,area,marker,leader,reveal});
  }
  $('mapSpotCount').textContent=`探索候補 ${spotVisuals.length}件`;
  layoutSpotLabels();
}
function focusSpot(i){
  if(!map)return;const v=spotVisuals[i];if(!v)return;
  if(v.reveal)map.setView(v.center,17,{animate:false});else map.fitBounds(v.area.getBounds(),{padding:[48,48],maxZoom:18,animate:false});
  layoutSpotLabels();v.marker.openPopup();
  if(!mapExpanded)$('mapFrame').scrollIntoView({block:'center',behavior:'smooth'});
}
async function discoverSpots(){if(journeyMode()!=='destination')return discoverOtherSpots();if(!route||!key||spotBusy||optionBusy)return;if($('routeMode').value==='distance'&&!$('targetKm').checkValidity()){$('targetKm').reportValidity();return;}const enabled=[...$('categories').querySelectorAll('input:checked')].map(e=>e.value);if(!enabled.length){$('spotStatus').textContent='スポットの種類を1つ以上選んでください。';return;}const path=routeSegments((baseRoute||route).geometry);if(!path.total){$('spotStatus').textContent='徒歩ルートを再取得してください。';return;}if(path.total>30000){$('spotStatus').textContent='試作版では30km以下の徒歩ルートで検索できます。';return;}invalidateSpots();const epoch=spotEpoch;spotBusy=true;updateSpotButton();const detour=Number($('detour').value),count=Number($('count').value);const endpoints=[points.start,points.goal];const samples=corridorSamples(path,detour);const categories=[...new Set(enabled.flatMap(g=>spotGroups[g]||[]))].join(',');let rows=[],failed=0,limited=0,lastError='';for(let i=0;i<samples.length;i++){if(epoch!==spotEpoch)return;$('spotStatus').textContent=`ルート周辺を検索中… ${i+1}/${samples.length}`;const s=samples[i];try{const data=await request('places',{categories,filter:`circle:${s.lon},${s.lat},${s.radius}`,bias:`proximity:${s.lon},${s.lat}`,lang:'ja',limit:100},'v2');if(epoch!==spotEpoch)return;const found=placesRows(data);if(found.length>=100)limited++;rows.push(...found);}catch(e){if(epoch!==spotEpoch)return;failed++;lastError=e.message;if(/HTTP (401|403|429)/.test(lastError)){failed=samples.length;break;}}}if(epoch!==spotEpoch)return;spotBusy=false;updateSpotButton();if(failed===samples.length){$('spotStatus').textContent=`スポット検索に失敗しました（${lastError||'通信エラー'}）。APIキー・利用枠・通信をご確認ください。`;return;}spotCandidates=buildCandidates(rows,path,detour,enabled,endpoints);spotBusy=true;updateSpotButton();updateAdventureReady();$('spotStatus').textContent='候補の実在情報・参考資料を確認中…';await enrichSpotCandidates(spotCandidates,epoch);if(epoch!==spotEpoch)return;spotBusy=false;updateSpotButton();spotSelection=selectSpots(spotCandidates,count,path.total);spotMeta={detour,enabled,count,samples:samples.length,failed,limited,candidateCount:spotCandidates.length};renderSpots(false);$('spotStatus').textContent=(spotSelection.length<count?`確認できた候補だけを出題します。不足分は自由発見・写真ミッションで楽しめます。`:'探索候補を選定しました。')+(failed?' 一部の範囲は取得できませんでした。':'')+(limited?' 一部の検索結果は取得上限に達しました。':'')+' 地図・資料に基づく候補です。現存・公開状況は保証できません。現地の通行・撮影可否を確認してください。';await generateRouteOptions();}

// v0.2.1: compare real pedestrian routes, not drawn straight-line shortcuts.
const OPTION_TITLES={base:'基本ルート',recommend:'おすすめ寄り道ルート',adventure:'冒険ルート'};
const OPTION_DESCS={base:'経由地点を指定しない徒歩経路',recommend:'発見と歩きやすさのバランス',adventure:'できるだけ多くの発見を経由'};
function validRoute(r){if(r?.kind==='free'){const c=r.geometry?.coordinates;return r.distance===0&&r.time===0&&[500,1000,2000,3000].includes(r.radius)&&r.geometry?.type==='LineString'&&Array.isArray(c)&&c.length===2&&c.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90)&&c[0][0]===c[1][0]&&c[0][1]===c[1][1];}return !!r&&Number.isFinite(r.distance)&&r.distance>0&&Number.isFinite(r.time)&&r.time>=0&&routeSegments(r.geometry).total>0;}
function validSpot(s){return !!s&&Number.isFinite(s.lat)&&Number.isFinite(s.lon)&&typeof s.name==='string'&&!!spotLabels[s.group];}
function resetRouteOptions(){optionEpoch++;optionBusy=false;routeOptions=[];selectedRouteId=null;moveMapToCompare(false);$('routeOptionsPanel').hidden=true;$('routeOptions').replaceChildren();$('routeOptionsStatus').textContent='';$('routeOptionsBtn').disabled=false;if(baseRoute){route=baseRoute;updateRouteInfo();if(map)showRoute({type:'Feature',geometry:route.geometry,properties:{}});}updateButtons();}
function updateRouteInfo(){if(!route)return;const label=routeOptions.find(o=>o.id===selectedRouteId)?.title||'徒歩ルート';$('routeInfo').textContent=`${label}：約 ${(route.distance/1000).toFixed(2)} km ・ 約 ${Math.ceil(route.time/60)} 分`;$('routeInfo').hidden=false;}
function spotsForRoute(pool,r,count,via=[]){const path=routeSegments(r.geometry);const chosen=[];const ids=new Set();const near=pool.map(s=>({...s,routePos:corridorPosition([s.lon,s.lat],path)})).filter(s=>s.routePos.distance<=70);for(const s of [...via.map(v=>near.find(n=>n.id===v.id)).filter(Boolean),...near.sort((a,b)=>b.score-a.score||a.routePos.distance-b.routePos.distance)]){if(chosen.length>=count)break;if(ids.has(s.id)||chosen.some(c=>meters([c.lon,c.lat],[s.lon,s.lat])<30))continue;ids.add(s.id);chosen.push(s);}return chosen.sort((a,b)=>a.routePos.along-b.routePos.along).map(({routePos,...s})=>({...s,routeDistance:Math.round(routePos.distance)}));}
function routeSamples(path){const n=Math.min(60,Math.max(2,Math.ceil(path.total/40)));return Array.from({length:n+1},(_,i)=>{const at=path.total*i/n;const s=path.segments.find(x=>at<=x.offset+x.len)||path.segments.at(-1);const t=Math.max(0,Math.min(1,(at-s.offset)/s.len));return [s.a[0]+(s.b[0]-s.a[0])*t,s.a[1]+(s.b[1]-s.a[1])*t];});}
function sameRoute(a,b){if(Math.abs(a.distance-b.distance)>Math.max(50,Math.min(a.distance,b.distance)*.07))return false;const x=routeSegments(a.geometry),y=routeSegments(b.geometry);return routeSamples(x).every(p=>corridorPosition(p,y).distance<=25)&&routeSamples(y).every(p=>corridorPosition(p,x).distance<=25);}
function buildOption(id,r,pool,count,via=[]){return {id,title:OPTION_TITLES[id],route:r,spots:spotsForRoute(pool,r,count,via)};}
function recommendStops(pool,count,total,detour){const weighted=pool.map(s=>({...s,score:s.score-65*s.distance/Math.max(1,detour)}));return selectSpots(weighted,Math.max(1,Math.ceil(count*.6)),total).map(s=>pool.find(p=>p.id===s.id));}
async function requestVia(via){const ps=[points.start,...via,points.goal];const data=await request('routing',{waypoints:ps.map(p=>`${p.lat},${p.lon}`).join('|'),mode:'walk',format:'geojson',units:'metric'});const f=data.features?.[0];const r={geometry:f?.geometry,distance:f?.properties?.distance,time:f?.properties?.time};if(!validRoute(r))throw Error('no route');return r;}
function renderRouteOptions(){const list=$('routeOptions');list.replaceChildren();$('routeOptionsPanel').hidden=false;for(const o of routeOptions){const b=document.createElement('button');b.type='button';b.className='route-option'+(o.id===selectedRouteId?' selected-route':'');b.setAttribute('aria-pressed',String(o.id===selectedRouteId));b.disabled=optionBusy;b.onclick=()=>chooseRoute(o.id);const top=document.createElement('div');top.className='route-option-head';const name=document.createElement('strong');name.textContent=o.title;const badge=document.createElement('span');badge.className='route-choice-mark';badge.textContent=o.id===selectedRouteId?'選択中':'選択';top.append(name,badge);const meta=document.createElement('div');meta.className='route-option-metrics';meta.textContent=`${Math.ceil(o.route.time/60)} 分  /  ${(o.route.distance/1000).toFixed(2)} km  /  発見候補 ${o.spots.length} 件`;const desc=document.createElement('small');const delta=o.route.distance-baseRoute.distance;desc.textContent=(o.id.startsWith('distance')?`希望距離との差 ${Math.abs(o.route.distance/1000-Number($('targetKm').value)).toFixed(2)} km`:OPTION_DESCS[o.id])+(o.id==='base'?'':` ・ 基本より ${delta>=0?'+':'−'}${Math.abs(delta/1000).toFixed(2)} km`);b.append(top,meta,desc);list.append(b);}$('routeOptionsBtn').disabled=optionBusy||!key||!spotCandidates.length;$('routeOptionsBtn').textContent=optionBusy?'ルートを計算中…':'寄り道ルートを作り直す';}
function chooseRoute(id,autoFit=false){if(optionBusy)return;const o=routeOptions.find(x=>x.id===id);if(!o)return;selectedRouteId=id;route=o.route;spotSelection=o.spots.slice();updateRouteInfo();renderRouteOptions();moveMapToCompare(true);if(map)showRoute({type:'Feature',geometry:route.geometry,properties:{}},false);renderSpots(false);if(autoFit&&map&&routeLayer)fitRoute();layoutSpotLabels();layoutRouteLabels();$('spotStatus').textContent=`${o.title}の探索候補 ${o.spots.length} 件。`+(o.spots.length<Number($('count').value)?' 目標数未満です。自由発見や写真ミッションでもスタンプを集められます。':'')+(spotMeta?.failed?' 一部の検索範囲は取得できませんでした。':'')+(spotMeta?.limited?' 一部の検索結果は取得上限に達しました。':'');}
async function generateRouteOptions(){if(optionBusy||!key||!baseRoute||!spotMeta)return;if($('routeMode').value==='distance'){if(!$('targetKm').checkValidity()){$('targetKm').reportValidity();return;}return generateDistanceOptions();}const epoch=++optionEpoch;optionBusy=true;const pool=spotCandidates.slice();const count=Number($('count').value),detour=Number($('detour').value);const path=routeSegments(baseRoute.geometry);const base=buildOption('base',baseRoute,pool,count);const opts=[base];routeOptions=opts;selectedRouteId='base';route=baseRoute;renderRouteOptions();updateButtons();$('routeOptionsStatus').textContent='徒歩ルートを計算中…';const rec=recommendStops(pool,count,path.total,detour);const adv=selectSpots(pool,count,path.total);const plans=[['recommend',rec],['adventure',adv]];let failures=0,duplicates=0,lastError='';const attempted=new Set();for(const [id,via] of plans){if(epoch!==optionEpoch)return;if(!via.length)continue;const signature=via.map(s=>s.id).join('|');if(attempted.has(signature)){duplicates++;continue;}attempted.add(signature);$('routeOptionsStatus').textContent=`${OPTION_TITLES[id]}を計算中…`;try{const r=await requestVia(via);if(epoch!==optionEpoch)return;const opt=buildOption(id,r,pool,count,via);if(!opt.spots.length||opts.some(o=>sameRoute(o.route,r))){duplicates++;continue;}opts.push(opt);}catch(e){if(epoch!==optionEpoch)return;failures++;lastError=e.message;if(/HTTP (401|403|429)/.test(lastError))break;}}
 if(epoch!==optionEpoch)return;optionBusy=false;routeOptions=opts;const preferred=opts.find(o=>o.id==='recommend')||opts.find(o=>o.id==='adventure')||base;chooseRoute(preferred.id,true);updateButtons();$('routeOptionsStatus').textContent=(opts.length===1?'異なる経路を取得できなかったため、基本ルートのみ表示しています。':`${opts.length} 種類のルートを取得しました。`)+(duplicates?' 同じ経路はまとめました。':'')+(failures?` 一部の経由ルートを取得できませんでした（${lastError||'通信エラー'}）。`:'')+' 寄り道の許容範囲は基準ルートからの直線距離です。';if(!$('setup').hidden)$('routeOptionsPanel').scrollIntoView({block:'start',behavior:'smooth'});}

// Distance mode: estimate promising stop combinations, verify by real routing API, rank actual lengths.
function estimateVia(via,base){const ps=[points.start,...via,points.goal];let line=0;for(let i=1;i<ps.length;i++)line+=meters([ps[i-1].lon,ps[i-1].lat],[ps[i].lon,ps[i].lat]);const direct=meters([points.start.lon,points.start.lat],[points.goal.lon,points.goal.lat]);return base.distance+Math.max(0,line-direct)*Math.min(1.7,Math.max(1,base.distance/Math.max(1,direct)));}
function distancePlans(pool,count,path,detour,target){const plans=[],seen=new Set();const add=via=>{via=via.filter(Boolean).slice(0,count).sort((a,b)=>a.along-b.along);if(!via.length)return;const sig=via.map(s=>s.id).join('|');if(seen.has(sig))return;seen.add(sig);plans.push({via,estimate:estimateVia(via,baseRoute)});};
 const sizes=[...new Set([1,2,3,Math.ceil(count*.6),count])].filter(n=>n<=count);
 for(const n of sizes){add(selectSpots(pool,n,path.total));add(selectSpots(pool.map(s=>({...s,score:s.score-80*s.distance/Math.max(1,detour)})),n,path.total));add(selectSpots(pool.map(s=>({...s,score:s.score+80*s.distance/Math.max(1,detour)})),n,path.total));}
 for(const s of pool.slice(0,30))add([s]);
 const sorted=plans.sort((a,b)=>Math.abs(a.estimate-target)-Math.abs(b.estimate-target));
 const result=sorted.slice(0,7);const longest=plans.slice().sort((a,b)=>b.estimate-a.estimate)[0];const shortest=plans.slice().sort((a,b)=>a.estimate-b.estimate)[0];for(const x of [longest,shortest])if(x&&!result.includes(x))result.push(x);return result;}
function rankDistanceOptions(opts,target){return opts.slice().sort((a,b)=>Math.abs(a.route.distance-target)-Math.abs(b.route.distance-target)||b.spots.length-a.spots.length).slice(0,3).map((o,i)=>({...o,id:'distance'+(i+1),title:i===0?'希望距離に最も近いルート':`距離候補 ${i+1}`}));}
async function generateDistanceOptions(){const epoch=++optionEpoch;optionBusy=true;const target=Number($('targetKm').value)*1000,pool=spotCandidates.slice(),count=Number($('count').value),detour=Number($('detour').value),path=routeSegments(baseRoute.geometry);const opts=[buildOption('base',baseRoute,pool,count)];routeOptions=[];selectedRouteId=null;renderRouteOptions();updateButtons();const plans=target<baseRoute.distance?[]:distancePlans(pool,count,path,detour,target);let failures=0,lastError='';
 for(let i=0;i<plans.length;i++){if(epoch!==optionEpoch)return;$('routeOptionsStatus').textContent=`希望距離に近いルートを計算中… ${i+1}/${plans.length}`;try{const r=await requestVia(plans[i].via);if(epoch!==optionEpoch)return;if(opts.some(o=>sameRoute(o.route,r)))continue;opts.push(buildOption('base',r,pool,count,plans[i].via));}catch(e){if(epoch!==optionEpoch)return;failures++;lastError=e.message;if(/HTTP (401|403|429)/.test(lastError))break;}}
 if(epoch!==optionEpoch)return;optionBusy=false;routeOptions=rankDistanceOptions(opts,target);chooseRoute(routeOptions[0].id,true);updateButtons();const best=routeOptions[0].route.distance;const delta=Math.abs(best-target);$('routeOptionsStatus').textContent=`希望 ${(target/1000).toFixed(1)} km ・ ${routeOptions.length} 件取得。`+(target<baseRoute.distance?' 希望距離が基準ルートより短いため、基準ルートを表示しています。':` 最も近い候補は ${(best/1000).toFixed(2)} km（差 ${(delta/1000).toFixed(2)} km）。`)+(failures?` 一部のルートを取得できませんでした（${lastError}）。`:'')+' 寄り道範囲内の候補から計算しています。希望距離と完全に一致するとは限りません。';if(!$('setup').hidden)$('routeOptionsPanel').scrollIntoView({block:'start',behavior:'smooth'});}

$('spotBtn').onclick=discoverSpots;
$('spotDetails').addEventListener('toggle',()=>{renderSpotMap();layoutRouteLabels();});
for(const id of ['count','detour','categories'])$(id).addEventListener('change',()=>invalidateSpots('条件が変わりました。探索スポットを再検索してください。'));
$('routeMode').addEventListener('change',()=>{syncFields();invalidateSpots('ルートの選び方が変わりました。探索スポットを再検索してください。');});
$('targetKm').addEventListener('input',()=>{const mode=$('targetKm').value!==''||$('targetKm').validity.badInput?'distance':'style';$('routeMode').value=mode;syncFields();if(spotMeta||spotBusy||optionBusy||routeOptions.length)invalidateSpots('希望距離が変わりました。探索スポットを再検索してください。');});
$('editWalkDistance').onclick=()=>{$('walkDistanceSettings').scrollIntoView({block:'center',behavior:'smooth'});$('targetKm').focus({preventScroll:true});};
$('explore').addEventListener('change',()=>{if(spotMeta)renderSpots(false)});
$('routeOptionsBtn').onclick=()=>generateRouteOptions();
$('jumpCompare').onclick=()=>{$('routeOptionsPanel').scrollIntoView({block:'start',behavior:'smooth'});};

// v0.3.0: local, category-grounded riddle prototype. No invented visual facts.
let game=null, gamePositionMarker=null, gameToken=0;
const LEVELS={easy:{radius:0,label:'EASY'},normal:{radius:100,label:'NORMAL'},hard:{radius:180,label:'HARD'},expert:{radius:260,label:'EXPERT'}};
const RIDDLES={
 '壁画':['壁が語る物語','紙でも額縁でもない場所に、絵が描かれているものを探そう。','街の壁や建物の外側に注目しよう。'],
 '銅像・像':['動かない住人','姿をかたどった、動かない作品を探そう。','人物や生き物など、何かの姿を表した像が手がかり。'],
 '彫刻':['かたちになった物語','何かを立体的な形で表現した作品を探そう。','平面の絵ではなく、立体的な造形に注目。'],
 'アート作品':['街にひそむ表現','街の一角に登録された芸術作品を探そう。','作品の形や説明板があれば手がかりになる。'],
 '時計':['時を知らせるもの','時の流れを目で確かめられるものを探そう。','時刻を表示する設備に注目。'],
 '噴水':['水の舞台','水を使った景観設備を探そう。','水が出ていない日でも設備そのものが目印。'],
 '機関車の記念物':['鉄の旅人','かつて走るために作られたものの記念物を探そう。','鉄道の動力を担う車両に関係する。'],
 '鉄道車両の記念物':['線路の記憶','鉄道の旅を思い出させる記念物を探そう。','鉄道車両に関係する記念物だ。'],
 '航空機の記念物':['空の記憶','空を移動する乗り物に関係する記念物を探そう。','航空機に関係する場所だ。'],
 '船の記念物':['水上の旅の記憶','水の上を移動する乗り物に関係する記念物を探そう。','船に関係する場所だ。'],
 '神社':['祈りの入口','日本の神々をまつる場所を探そう。','鳥居や社号標があれば手がかりになる。'],
 '寺院':['静かな祈り','仏教の祈りに関係する場所を探そう。','寺号やお堂があれば目印になる。'],
 '礼拝施設':['祈りの場所','人々が祈りをささげるための場所を探そう。','施設の表示や案内に注目。'],
 '記念碑・記念物':['残された記憶','人や出来事などを記憶にとどめるためのものを探そう。','碑文や説明板があれば読んでみよう。'],
 '遺跡':['過去への入口','昔の営みを今に伝える場所を探そう。','史跡の表示や案内板があれば確認しよう。'],
 '建築物':['街に残る建物','地図で見どころとして登録された建物を探そう。','建物の名称や案内表示があれば手がかりになる。'],
 '展望地点':['視線のその先','周囲の景色を眺める場所を探そう。','展望地点として登録されている。'],
 '公園・庭園':['街のひと休み','屋外で過ごすために整えられた場所を探そう。','公園や庭園の入口・名称表示に注目。'],
};
const GROUP_RIDDLES={art:['街の表現','芸術に関係するものを探そう。','アート作品の案内や形に注目。'],history:['時の手がかり','歴史や街の記憶に関係する場所を探そう。','史跡・建物・記念物などの案内に注目。'],nature:['外の風景','自然や風景を楽しむ場所を探そう。','公園や景観に関係する場所だ。'],religion:['祈りの手がかり','祈りに関係する施設を探そう。','施設の案内や名称を確認しよう。'],odd:['いつもと違う発見','地図で見どころとして登録されたものを探そう。','観光用の案内や対象物の表示があれば確認しよう。']};
function makeRiddle(s,setting,random=Math.random){const levels=Object.keys(LEVELS);const level=setting==='random'?levels[Math.min(levels.length-1,Math.floor(random()*levels.length))]:LEVELS[setting]?setting:'normal';const q=s.quality||spotQuality(s.type,legacySpotName(s));const r=RIDDLES[s.type]||GROUP_RIDDLES[s.group]||GROUP_RIDDLES.odd;return {...s,quality:q,level,title:r[0],clue:level==='expert'||level==='hard'?'この範囲にある「'+s.type+'」を探そう。':r[1],hints:[s.type+'として地図に登録されています。'+(s.description?' 資料の説明：'+s.description:''),'地図の探索範囲を絞りました。正体・位置もいつでも確認できます。'],hint:0,found:false,unlocked:false};}
function areaFor(s,index){const initial=LEVELS[s.level].radius;const radius=s.found||s.revealed||broadSpot(s)?0:s.hint>=2?Math.min(initial,55):initial;if(!radius)return {center:[s.lat,s.lon],radius:0};const angle=(index*2.399963+1.2);const offset=radius*.36;return {center:[s.lat+Math.cos(angle)*offset/111195,s.lon+Math.sin(angle)*offset/(111195*Math.max(.1,Math.cos(s.lat*rad)))],radius};}
function unlockSequential(g){const next=g.spots.find(s=>!s.found);if(next)next.unlocked=true;}
function unlockNearby(g,position){if(!position||position.accuracy>100)return 0;let n=0;for(const s of g.spots){if(!s.found&&!s.unlocked&&meters([position.lon,position.lat],[s.lon,s.lat])<=250){s.unlocked=true;n++;}}return n;}
function adventureReady(){return !!(points.start&&points.goal&&validRoute(route)&&!spotBusy&&!optionBusy);}
function updateAdventureReady(){const ready=adventureReady();$('startAdventure').disabled=$('summaryStart').disabled=!ready;$('adventureReady').textContent=ready?'冒険を開始できます。探索候補がなくても写真ミッションを楽しめます。':journeyMode()==='free'?'探索範囲を設定してから冒険を開始できます。':'徒歩ルートを取得してから冒険を開始できます。';}
function startGame(){if(game||!adventureReady()||draftRecord||!draftReady)return;const mode='all';game={mode,spots:spotSelection.map(s=>makeRiddle(s,$('difficulty').value)),target:Number($('count').value),started:Date.now(),rule:'arrival',limit:Number($('timeLimit').value),extras:[],missions:makeMissions(),plan:savedPlan(),finished:null};gameToken++;if(mode==='all')game.spots.forEach(s=>s.unlocked=true);else if(mode==='sequential')unlockSequential(game);$('spotDetails').open=false;pick(null);$('playRoute').textContent=journeyTitle(savedPlan())+' ｜ '+(route.kind==='free'?'半径 '+(route.radius/1000)+' km':(route.distance/1000).toFixed(2)+' km');screen('play');$('settingsBtn').hidden=true;$('playMap').append($('mapFrame'));$('playLocationStatus').textContent=mode==='nearby'?'現在地を確認すると、約250m以内の謎が解放されます。':'現在地を地図に表示できます。';$('playStatus').textContent='';$('goalStatus').textContent='';$('playLocate').disabled=false;if(!map)initMap();if(map){map.invalidateSize({pan:false});showRoute({type:'Feature',geometry:route.geometry,properties:{}},false);}renderGame();if(map)requestAnimationFrame(()=>{if(game){map.invalidateSize({pan:false});fitRoute();}});}
function gameButton(label,handler,cls='ghost'){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.onclick=handler;return b;}
function gameText(tag,text,cls=''){const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;}
// v0.4.0: private, on-device photo category check + fresh GPS. No exact landmark recognition.
const PHOTO_TYPES={
 '壁画':'a mural painted on an outdoor wall', '銅像・像':'a statue of a person or animal', '彫刻':'an outdoor three dimensional sculpture', 'アート作品':'an outdoor public artwork',
 '時計':'a public outdoor clock or clock tower', '噴水':'an outdoor fountain', '機関車の記念物':'a preserved railway locomotive on display', '鉄道車両の記念物':'a preserved railway carriage on display', '航空機の記念物':'an aircraft on public display', '船の記念物':'a ship or boat on public display',
 '神社':'a Japanese Shinto shrine or torii gate', '寺院':'a Japanese Buddhist temple', '礼拝施設':'a religious place of worship', '記念碑・記念物':'a commemorative monument or memorial plaque', '遺跡':'an archaeological ruin or historic site', '建築物':'an exterior of a historic or notable building', '展望地点':'an outdoor scenic viewpoint', '公園・庭園':'a public park or garden'
};
const PHOTO_DECOYS=['a close up of food or drink','a selfie or portrait of a person','an ordinary shop sign or advertisement','an ordinary street or parking lot','a car or bicycle','an indoor room or furniture','a random object or blank blurry image'];
const PHOTO_GROUP={art:'an outdoor public artwork',history:'a historic site or monument',nature:'a public park or scenic viewpoint',religion:'a religious place of worship',odd:'an outdoor tourist attraction'};
let photoModelPromise=null,photoBusy=false;
function bounded(promise,ms=45000){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('確認に時間がかかっています。自己申告で記録することもできます。')),ms);})]).finally(()=>clearTimeout(timer));}
function broadSpot(s){return (s.quality||spotQuality(s.type,legacySpotName(s)))!=='high';}
function photoSubject(s){const q=s.quality||spotQuality(s.type,legacySpotName(s));return q==='low'||q==='excluded'?`${s.type||'見どころ'}の好きな風景・案内表示`:s.type+'（対象そのもの、または名称・案内表示）';}
function photoLabels(s){const target=s.aiTarget||PHOTO_TYPES[s.type]||PHOTO_GROUP[s.group]||PHOTO_GROUP.odd;if(s.aiTarget)return [...new Set([target,...MISSION_DECOYS.filter(x=>x!==target)])];return [target,...PHOTO_DECOYS,...['a statue or outdoor sculpture','a Japanese religious building','a public park or garden','a mural on a wall','a clock or fountain'].filter(x=>x!==target&&!(s.group==='art'&&/statue|sculpture|mural/.test(x))&&!(s.group==='religion'&&/religious/.test(x))&&!(s.group==='nature'&&/park/.test(x))&&!(s.type==='時計'||s.type==='噴水'?/clock|fountain/.test(x):false))];}
function evaluatePhotoScores(results,target){if(!Array.isArray(results)||!results.length)return {state:'uncertain'};const ranked=results.filter(r=>typeof r.label==='string'&&Number.isFinite(r.score)).sort((a,b)=>b.score-a.score);const match=ranked.find(x=>x.label===target);if(!match||ranked.length<2)return {state:'uncertain'};const rival=ranked.find(x=>x.label!==target);const margin=match.score-(rival?.score??1);return {state:ranked[0].label===target&&match.score>=.35&&margin>=.12?'match':ranked[0].label!==target&&ranked[0].score-match.score>=.20?'mismatch':'uncertain'};}
function evaluatePhotoGPS(s,p){if(!p||!Number.isFinite(p.accuracy)||p.accuracy<0||p.accuracy>50||!Number.isFinite(p.lon)||!Number.isFinite(p.lat))return {state:'uncertain'};const distance=meters([p.lon,p.lat],[s.lon,s.lat]);return {state:distance<=80?'near':distance-p.accuracy>80?'far':'uncertain',distance:Math.round(distance)};}
function photoDecision(ai,gps){if(ai.state==='mismatch'||gps.state==='far')return 'retry';if(ai.state==='match'&&gps.state==='near')return 'accept';return 'hold';}
// One shared on-device inference task: a timed-out UI must not launch overlapping model work.
let photoInferenceRunning=false,modelProgress=()=>{};
async function runPhotoInference(blob,labels,progress=()=>{}){if(photoInferenceRunning)throw Error('前のAI処理が継続中です。手入力または自己申告で記録できます。');photoInferenceRunning=true;modelProgress=progress;try{if(!photoModelPromise){photoModelPromise=(async()=>{const lib=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');lib.env.allowLocalModels=false;lib.env.useBrowserCache=true;if(lib.env.backends?.onnx?.wasm)lib.env.backends.onnx.wasm.numThreads=1;const classifier=await lib.pipeline('zero-shot-image-classification','Xenova/clip-vit-base-patch32',{device:'wasm',dtype:'q8',progress_callback:e=>{if(e.status==='progress'&&Number.isFinite(e.progress))modelProgress(`AIモデルを準備中… ${Math.round(e.progress)}%`);}});return {classifier,RawImage:lib.RawImage};})();photoModelPromise.catch(()=>{photoModelPromise=null;});}progress('AIモデルを準備中（初回は時間がかかります）…');const {classifier,RawImage}=await photoModelPromise;progress('画像の特徴を照合中…');const image=await RawImage.fromBlob(blob);return await classifier(image,labels);}finally{photoInferenceRunning=false;modelProgress=()=>{};}}
async function classifyPhoto(blob,s,progress){const labels=photoLabels(s);return evaluatePhotoScores(await runPhotoInference(blob,labels,progress),labels[0]);}
function freshPhotoPosition(){const p=window.walkRecorder?.latest();if(p&&Date.now()-p.at>=0&&Date.now()-p.at<=5000&&p.accuracy<=35)return Promise.resolve({lat:p.lat,lon:p.lon,accuracy:p.accuracy});return new Promise(resolve=>{if(!navigator.geolocation){resolve(null);return;}navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy}),()=>resolve(null),{enableHighAccuracy:true,timeout:12000,maximumAge:0});});}
async function preparePhoto(file){if(!file||!file.type.startsWith('image/')||file.size>30*1024*1024)throw new Error('30MB以下の画像を選択してください。');const url=URL.createObjectURL(file);try{const image=new Image();image.src=url;await image.decode();const scale=Math.min(1,1280/Math.max(image.naturalWidth,image.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(image.naturalWidth*scale));c.height=Math.max(1,Math.round(image.naturalHeight*scale));const ctx=c.getContext('2d');if(!ctx)throw new Error('画像処理を利用できません。');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.84));if(!blob)throw new Error('画像を処理できません。');return {blob,preview:c.toDataURL('image/jpeg',.84)};}finally{URL.revokeObjectURL(url);}}
function photoValid(g,s,token){return game===g&&gameToken===token&&!s.found&&s.unlocked&&!s.skipped;}
async function choosePhoto(g,s,i,file,fromCamera=false){if(!file||photoBusy||goalBusy||!photoValid(g,s,gameToken))return;const token=gameToken;photoBusy=true;s.photo=null;s.photoMessage='写真を読み込み中…';s.photoState='preparing';renderGame();try{const [photo,location]=await Promise.all([bounded(preparePhoto(file),20000),recordPhotoPosition(g,fromCamera)]);if(location)photo.location=location;if(!photoValid(g,s,token))return;s.photo=photo;s.photoState='ready';s.photoMessage='写真を確認し、AI・GPS判定または自己申告で記録できます。';}catch(e){if(photoValid(g,s,token)){s.photoState='error';s.photoMessage=e.message||'写真を読み込めませんでした。';}}finally{photoBusy=false;if(game===g&&gameToken===token)renderGame();else if(game)renderGame();}}
function revealPhotoSpot(g,s,i){s.found=true;s.revealed=true;s.skipped=false;s.photoState='accepted';s.foundAt=Date.now();if(g.mode==='sequential')unlockSequential(g);const name=s.name||s.type||'名称未登録のスポット';$('playStatus').textContent=`発見成功！ 正体は「${name}」です。`;renderGame();requestAnimationFrame(()=>{if(game===g){const card=$('riddle-'+i);card?.scrollIntoView({behavior:'smooth',block:'center'});}});}
async function verifyPhoto(g,s,i){if(photoBusy||goalBusy||!s.photo||!photoValid(g,s,gameToken))return;const token=gameToken;photoBusy=true;s.photoState='checking';s.photoMessage='現在地とAIモデルを確認中…';renderGame();const notify=message=>{if(photoValid(g,s,token)&&s.photoState==='checking'){s.photoMessage=message;const status=$('photo-status-'+i);if(status)status.textContent=message;}};try{const gpsPromise=freshPhotoPosition();const ai=await bounded(classifyPhoto(s.photo.blob,s,notify));const gps=evaluatePhotoGPS(s,await gpsPromise);if(!photoValid(g,s,token))return;s.photoCheck={ai:ai.state,gps:gps.state};const decision=photoDecision(ai,gps);if(decision==='accept'){s.verification='AI種別＋GPS（推定）';revealPhotoSpot(g,s,i);}else{s.photoState=decision;s.photoMessage=(ai.state==='mismatch'?'写真の特徴が対象の種類と一致しませんでした。':ai.state==='uncertain'?'AIが写真の特徴を十分に判別できませんでした。':'AIで対象の種類と一致する可能性を確認しました。')+' '+(gps.state==='far'?'対象の近くで再度判定してください。':gps.state==='uncertain'?'位置情報の許可・GPS精度を確認してください。':'GPSは対象の近くです。')+' 撮り直す・正体を確認する・自己申告で記録することができます。';}}catch(e){if(photoValid(g,s,token)){s.photoState='error';s.photoMessage='AIを利用できないか、確認に時間がかかっています。再試行または自己申告で記録できます。';console.warn('Photo recognition failed',e?.name||'Error');}}finally{photoBusy=false;if(game)renderGame();}}
function manualSpot(g,s,i){if(game!==g||s.found||!s.photo||photoBusy||goalBusy)return;if(!window.confirm('対象の場所で撮影した写真として、自己申告で記録しますか？ AI・GPS確認済みとは区別されます。'))return;s.verification='自己申告';revealPhotoSpot(g,s,i);}
function photoControls(g,s,i){const wrap=document.createElement('div');wrap.className='photo-controls';const capture=document.createElement('input');capture.type='file';capture.accept='image/*';capture.setAttribute('capture','environment');capture.hidden=true;capture.onchange=()=>choosePhoto(g,s,i,capture.files?.[0],true);const gallery=document.createElement('input');gallery.type='file';gallery.accept='image/*';gallery.hidden=true;gallery.onchange=()=>choosePhoto(g,s,i,gallery.files?.[0]);const row=document.createElement('div');row.className='riddle-buttons';const cameraButton=gameButton(s.photo?'撮り直す':'写真を撮る',()=>capture.click(),'primary');const galleryButton=gameButton('写真を選ぶ',()=>gallery.click(),'secondary');cameraButton.disabled=galleryButton.disabled=photoBusy||goalBusy;row.append(cameraButton,galleryButton);wrap.append(capture,gallery,row);if(s.photo){const image=document.createElement('img');image.src=s.photo.preview;image.alt='判定する写真';image.className='stamp-photo';wrap.append(image);const check=gameButton(s.photoState==='checking'?'AI判定中…':'AI・GPSで判定する',()=>verifyPhoto(g,s,i),'primary');check.disabled=photoBusy||goalBusy;const manual=gameButton(['high','medium'].includes(s.quality||spotQuality(s.type,legacySpotName(s)))?'自己申告で記録する':'この場所の写真を記録する',()=>manualSpot(g,s,i),'secondary');manual.disabled=photoBusy||goalBusy;if(['high','medium'].includes(s.quality||spotQuality(s.type,legacySpotName(s))))wrap.append(check);wrap.append(manual);}const status=gameText('p',s.photoMessage||'写真を撮影して記録できます。AIは対象の種類を推定する補助機能です。','tiny muted photo-status');status.id='photo-status-'+i;status.setAttribute('role','status');status.setAttribute('aria-live','polite');wrap.append(status);return wrap;}
function renderGame(){if(!game)return;const g=game,n=g.spots.filter(s=>s.found).length;$('playMode').textContent='自由探索';$('playFallback').hidden=true;const list=$('playCards');list.replaceChildren();if(!g.spots.length)list.append(gameText('p','指定スポットがない場合も、写真ミッションや自由発見を楽しめます。','panel muted'));g.spots.forEach((s,i)=>{const c=document.createElement('article');c.id='riddle-'+i;c.className='panel riddle-card'+(s.found?' riddle-found':s.skipped?' riddle-skipped':'');const state=s.found?'発見済み':s.skipped?'見送り':s.revealed?'正体確認済み':broadSpot(s)?qualityLabel(s):LEVELS[s.level]?.label||'探索';c.append(gameText('p',`SPOT ${String(i+1).padStart(2,'0')} / ${state}`,'eyebrow'));const focus=()=>{const j=spotVisuals.findIndex(v=>v.gameIndex===i);if(j>=0)focusSpot(j);};if(s.found){c.append(gameText('p','発見成功！ スタンプ獲得','stamp-success'),gameText('h3',s.name||s.type||'名称未登録のスポット'),gameText('p',`${s.type||spotLabels[s.group]} ｜ ${s.verification||'写真記録'}`,'muted tiny'));if(s.photo?.preview){const image=document.createElement('img');image.src=s.photo.preview;image.alt='獲得した写真スタンプ';image.className='stamp-photo';c.append(image);}appendSpotEvidence(c,s,true);c.append(gameButton('地図で発見場所を見る',focus,'secondary'));}else{const known=s.revealed||broadSpot(s);c.append(gameText('h3',known?s.name||s.type:s.level==='expert'&&s.hint===0?'何が隠れている？':s.title));if(!known)c.append(gameText('p',s.clue,'riddle-clue'));c.append(gameText('p','撮影対象：'+photoSubject(s),'riddle-hint'));if(s.revealed||s.found)appendSpotEvidence(c,s,true);else if(known)appendSpotEvidence(c,s,false);else if(s.hint>=1||s.level==='easy')appendSpotEvidence(c,s,false);if(s.skipped){c.append(gameText('p','今回は見送り。いつでも再挑戦できます。','tiny muted'),gameButton('もう一度挑戦する',()=>{s.skipped=false;renderGame();},'secondary'));}else{if(!known)for(let h=0;h<s.hint;h++)if(s.hints[h])c.append(gameText('p',`ヒント ${h+1} ｜ ${s.hints[h]}`,'riddle-hint'));const area=areaFor(s,i);c.append(gameText('p',area.radius?`探索範囲：半径約${area.radius}m`:'探索範囲：地図上の地点','tiny muted'));const buttons=document.createElement('div');buttons.className='riddle-buttons';buttons.append(gameButton('地図で探す',focus));if(!known){const hint=gameButton(`ヒントを見る（${s.hint}/2）`,()=>{if(s.hint<2){s.hint++;renderGame();}});hint.disabled=s.hint>=2;buttons.append(hint);}if(!s.revealed)buttons.append(gameButton('正体・位置を確認',()=>{s.revealed=true;renderGame();}));const skip=gameButton('今回は見送る',()=>{s.skipped=true;renderGame();});skip.disabled=photoBusy||goalBusy;buttons.append(skip);c.append(buttons,photoControls(g,s,i));}}list.append(c);});renderSpotMap();}
function renderGameSpots(){if(!game||!map||!window.L)return;spotLayer=L.featureGroup().addTo(map);spotLabelLayer=L.layerGroup().addTo(map);game.spots.forEach((s,i)=>{if(!s.unlocked&&!s.found)return;const {center,radius}=areaFor(s,i),reveal=radius===0;const area=reveal?L.circleMarker(center,{radius:6,color:s.found?'#367a55':'#9f7941',weight:2,fillColor:'#fff',fillOpacity:1,interactive:false}):L.circle(center,{radius,color:'#ad864d',weight:1.5,dashArray:'5 4',fillColor:'#d9bd85',fillOpacity:.15,interactive:false});area.addTo(spotLayer);const leader=L.polyline([],{color:'#87652f',weight:1.5,interactive:false}).addTo(spotLabelLayer);const title=s.found||s.revealed||broadSpot(s)?s.name||s.type:`秘密のスポット ${i+1}`;const marker=L.marker(center,{icon:L.divIcon({className:'spot-pin-wrap',html:`<span class="spot-pin${s.found?' game-found-pin':s.skipped?' game-skipped-pin':''}">${String(i+1).padStart(2,'0')}</span>`,iconSize:[32,32],iconAnchor:[16,16]}),title,alt:title,zIndexOffset:800,bubblingMouseEvents:false}).addTo(spotLabelLayer);const popup=document.createElement('div');popup.textContent=title;marker.bindPopup(popup,{autoPan:false});spotVisuals.push({center,area,marker,leader,reveal,gameIndex:i});});$('mapSpotCount').textContent=`解放済み ${spotVisuals.length}件`;layoutSpotLabels();}
function locateGame(){if(!game)return;if(!navigator.geolocation){$('playLocationStatus').textContent='位置情報は利用できません。';return;}const token=gameToken;$('playLocate').disabled=true;$('playLocationStatus').textContent='現在地を取得中…';navigator.geolocation.getCurrentPosition(p=>{if(token!==gameToken||!game)return;$('playLocate').disabled=false;const position={lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy};if(map){if(gamePositionMarker)map.removeLayer(gamePositionMarker);gamePositionMarker=L.circleMarker([position.lat,position.lon],{radius:8,color:'#fff',weight:3,fillColor:'#2176e5',fillOpacity:1}).addTo(map);}const n=game.mode==='nearby'?unlockNearby(game,position):0;$('playLocationStatus').textContent=position.accuracy>100?'位置の精度が低いため自動解放しません。再取得するか手動解放を利用してください。':`現在地を取得しました（精度 約${Math.round(position.accuracy)}m）。`+(game.mode==='nearby'?n?` ${n}件の謎を解放しました。`:' 近くに新しい謎はありません。':'');renderGame();},()=>{if(token!==gameToken||!game)return;$('playLocate').disabled=false;$('playLocationStatus').textContent='現在地を取得できません。位置情報の許可・通信状況をご確認ください。';},{enableHighAccuracy:true,timeout:12000,maximumAge:0});}
function exitGame(){if(!game)return true;if(!window.confirm('冒険を終了しますか？ 今回の写真スタンプは保存されません。'))return false;if(mapExpanded)expandMap(false);game=null;gameToken++;if(map&&gamePositionMarker)map.removeLayer(gamePositionMarker);gamePositionMarker=null;$('settingsBtn').hidden=false;screen('setup');moveMapToCompare(routeOptions.length>0);if(map){map.invalidateSize({pan:false});showRoute({type:'Feature',geometry:route.geometry,properties:{}},false);}renderSpots(false);return true;}
$('startAdventure').onclick=$('summaryStart').onclick=startGame;$('playLocate').onclick=locateGame;$('playExit').onclick=exitGame;$('playFallback').onclick=()=>{if(!game||game.mode!=='nearby')return;const s=game.spots.find(s=>!s.unlocked&&!s.found);if(s){s.unlocked=true;$('playStatus').textContent='位置情報を使わずに謎を1件解放しました。';renderGame();}};
// Keep readiness in sync when candidate generation succeeds or is invalidated.
const originalRenderSpots=renderSpots;renderSpots=function(autoFit=true){originalRenderSpots(autoFit);updateAdventureReady();};
const originalInvalidateSpots=invalidateSpots;invalidateSpots=function(message=''){originalInvalidateSpots(message);updateAdventureReady();};


// v0.4.1: one resumable local adventure, bonus photo stamps and finish conditions.
// v0.9.2: stable catalog order (append only; multiplayer keys depend on it).
const MISSION_CATALOG=
[
 {
  "id": "red",
  "title": "赤い郵便ポストを見つけよう！",
  "aiTarget": "a red postal mailbox or postbox on a street",
  "category": "街のアイテム",
  "difficulty": "normal"
 },
 {
  "id": "stairs",
  "title": "屋外の階段を見つけよう！",
  "aiTarget": "outdoor stairs or steps",
  "category": "街のアイテム",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "bike",
  "title": "自転車を見つけよう！",
  "aiTarget": "a bicycle parked outdoors",
  "category": "街のアイテム",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "clock",
  "title": "街の時計を見つけよう！",
  "aiTarget": "a public outdoor clock or clock tower",
  "category": "街のアイテム",
  "spotType": "時計",
  "difficulty": "hard"
 },
 {
  "id": "manhole",
  "title": "マンホールのふたを見つけよう！",
  "aiTarget": "a round manhole cover on the ground",
  "category": "街のアイテム",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "vending",
  "title": "自動販売機を見つけよう！",
  "aiTarget": "an outdoor vending machine",
  "category": "街のアイテム",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "bench",
  "title": "ベンチを見つけよう！",
  "aiTarget": "an outdoor bench",
  "category": "街のアイテム",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "sign",
  "title": "面白い看板を見つけよう！",
  "aiTarget": "an outdoor sign with an interesting design",
  "category": "街のアイテム",
  "difficulty": "normal"
 },
 {
  "id": "mirror",
  "title": "カーブミラーを見つけよう！",
  "aiTarget": "a convex traffic safety mirror on a pole",
  "category": "街のアイテム",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "streetlight",
  "title": "街灯を見つけよう！",
  "aiTarget": "an outdoor street lamp",
  "category": "街のアイテム",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "flowers",
  "title": "道端の花を見つけよう！",
  "aiTarget": "flowers growing outdoors or in a flower planter",
  "category": "小さな自然",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "tree",
  "title": "大きな木を見つけよう！",
  "aiTarget": "a large tree outdoors",
  "category": "小さな自然",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "leaf",
  "title": "形が面白い葉っぱを見つけよう！",
  "aiTarget": "a distinctive shaped plant leaf",
  "category": "小さな自然",
  "difficulty": "normal"
 },
 {
  "id": "grass",
  "title": "アスファルトの隙間に生える草を見つけよう！",
  "aiTarget": "grass growing through cracks in pavement",
  "category": "小さな自然",
  "difficulty": "normal"
 },
 {
  "id": "bird",
  "title": "街の鳥を見つけよう！",
  "aiTarget": "a bird outdoors",
  "category": "小さな自然",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "pine",
  "title": "松の木を見つけよう！",
  "aiTarget": "a pine tree",
  "category": "小さな自然",
  "difficulty": "hard"
 },
 {
  "id": "moss",
  "title": "苔を見つけよう！",
  "aiTarget": "green moss growing outdoors",
  "category": "小さな自然",
  "difficulty": "normal"
 },
 {
  "id": "fruit",
  "title": "木の実を見つけよう！",
  "aiTarget": "nuts or berries growing on a tree",
  "category": "小さな自然",
  "difficulty": "hard"
 },
 {
  "id": "planter",
  "title": "植木鉢を見つけよう！",
  "aiTarget": "an outdoor potted plant",
  "category": "小さな自然",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "fallen",
  "title": "落ち葉を見つけよう！",
  "aiTarget": "fallen leaves on the ground",
  "category": "小さな自然",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "statue",
  "title": "人物や動物の像を見つけよう！",
  "aiTarget": "an outdoor statue depicting a person or animal",
  "category": "街の歴史・文化",
  "spotType": "銅像・像",
  "difficulty": "rare"
 },
 {
  "id": "memorial",
  "title": "記念碑を見つけよう！",
  "aiTarget": "an outdoor commemorative monument or memorial stone",
  "category": "街の歴史・文化",
  "spotType": "記念碑・記念物",
  "difficulty": "rare"
 },
 {
  "id": "mural",
  "title": "壁画を見つけよう！",
  "aiTarget": "a mural painted on an outdoor wall",
  "category": "街の歴史・文化",
  "spotType": "壁画",
  "difficulty": "rare"
 },
 {
  "id": "sculpture",
  "title": "彫刻を見つけよう！",
  "aiTarget": "an outdoor sculpture",
  "category": "街の歴史・文化",
  "spotType": "彫刻",
  "difficulty": "rare"
 },
 {
  "id": "fountain",
  "title": "噴水を見つけよう！",
  "aiTarget": "an outdoor water fountain",
  "category": "街の歴史・文化",
  "spotType": "噴水",
  "difficulty": "rare"
 },
 {
  "id": "torii",
  "title": "鳥居を見つけよう！",
  "aiTarget": "a Japanese torii gate",
  "category": "街の歴史・文化",
  "difficulty": "hard"
 },
 {
  "id": "lantern",
  "title": "石灯籠を見つけよう！",
  "aiTarget": "a Japanese stone lantern",
  "category": "街の歴史・文化",
  "difficulty": "rare"
 },
 {
  "id": "retro",
  "title": "レトロな看板を見つけよう！",
  "aiTarget": "a vintage outdoor shop sign",
  "category": "街の歴史・文化",
  "difficulty": "rare"
 },
 {
  "id": "tiles",
  "title": "瓦屋根を見つけよう！",
  "aiTarget": "a traditional Japanese tiled roof",
  "category": "街の歴史・文化",
  "difficulty": "normal"
 },
 {
  "id": "brick",
  "title": "レンガ造りのものを見つけよう！",
  "aiTarget": "a brick wall or brick structure outdoors",
  "category": "街の歴史・文化",
  "difficulty": "hard"
 },
 {
  "id": "blue",
  "title": "青いものを見つけよう！",
  "aiTarget": "a prominently blue object outdoors",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "yellow",
  "title": "黄色いものを見つけよう！",
  "aiTarget": "a prominently yellow object outdoors",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "green",
  "title": "緑色の人工物を見つけよう！",
  "aiTarget": "a green man-made object outdoors",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "pink",
  "title": "ピンク色のものを見つけよう！",
  "aiTarget": "a pink object or flower outdoors",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "white",
  "title": "白いものを見つけよう！",
  "aiTarget": "a prominently white object outdoors",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "round",
  "title": "丸いものを見つけよう！",
  "aiTarget": "a circular object outdoors",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "triangle",
  "title": "三角形のものを見つけよう！",
  "aiTarget": "a triangular object outdoors",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "heart",
  "title": "ハート形のものを見つけよう！",
  "aiTarget": "a heart shaped object or motif outdoors",
  "category": "色と形",
  "difficulty": "rare"
 },
 {
  "id": "animal",
  "title": "動物をかたどったものを見つけよう！",
  "aiTarget": "an animal shaped decoration or sign outdoors",
  "category": "色と形",
  "difficulty": "hard"
 },
 {
  "id": "stripe",
  "title": "しま模様を見つけよう！",
  "aiTarget": "a striped pattern on an outdoor object",
  "category": "色と形",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "bridge",
  "title": "橋を見つけよう！",
  "aiTarget": "a bridge outdoors",
  "category": "街の風景",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "rail",
  "title": "線路を安全な場所から撮ろう！",
  "aiTarget": "railway tracks viewed from a safe public place",
  "category": "街の風景",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "park",
  "title": "公園の好きな風景を撮ろう！",
  "aiTarget": "a scenic view of a public park or garden",
  "category": "街の風景",
  "spotType": "公園・庭園",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "view",
  "title": "見晴らしのよい景色を撮ろう！",
  "aiTarget": "an open scenic view from a public viewpoint",
  "category": "街の風景",
  "spotType": "展望地点",
  "difficulty": "hard"
 },
 {
  "id": "path",
  "title": "小さな路地を見つけよう！",
  "aiTarget": "a narrow public pedestrian street or alley",
  "category": "街の風景",
  "difficulty": "normal"
 },
 {
  "id": "map",
  "title": "街の案内地図を見つけよう！",
  "aiTarget": "an outdoor neighborhood map sign",
  "category": "街の風景",
  "difficulty": "normal"
 },
 {
  "id": "crosswalk",
  "title": "横断歩道を歩道から撮ろう！",
  "aiTarget": "a pedestrian crosswalk viewed from the sidewalk",
  "category": "街の風景",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "fence",
  "title": "模様のある柵を見つけよう！",
  "aiTarget": "a decorative patterned fence outdoors",
  "category": "街の風景",
  "difficulty": "normal"
 },
 {
  "id": "river",
  "title": "水辺の風景を撮ろう！",
  "aiTarget": "a river canal or pond landscape",
  "category": "街の風景",
  "difficulty": "hard"
 },
 {
  "id": "entrance",
  "title": "特徴のある公共施設の入口を見つけよう！",
  "aiTarget": "an exterior entrance of a public building",
  "category": "街の風景",
  "difficulty": "hard"
 },
 {
  "id": "sky",
  "title": "空を見上げて撮ろう！",
  "aiTarget": "a photograph looking upward at the sky",
  "category": "写真の視点",
  "difficulty": "hard",
  "retired": true
 },
 {
  "id": "shadow",
  "title": "面白い影を見つけよう！",
  "aiTarget": "an interesting shadow cast outdoors",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "reflection",
  "title": "反射している景色を撮ろう！",
  "aiTarget": "a reflected outdoor scene in glass or water",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "light",
  "title": "光と影の境目を撮ろう！",
  "aiTarget": "contrasting sunlight and shadow outdoors",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "pattern",
  "title": "繰り返す模様を見つけよう！",
  "aiTarget": "a repeating geometric pattern outdoors",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "texture",
  "title": "面白い質感を撮ろう！",
  "aiTarget": "an interesting close-up outdoor texture",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "cloud",
  "title": "形が面白い雲を見つけよう！",
  "aiTarget": "a distinctively shaped cloud in the sky",
  "category": "写真の視点",
  "difficulty": "rare"
 },
 {
  "id": "contrast",
  "title": "自然と人工物が並ぶ風景を撮ろう！",
  "aiTarget": "plants next to a man-made outdoor structure",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "frame",
  "title": "何かの隙間から見える景色を撮ろう！",
  "aiTarget": "an outdoor view framed by an opening",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "letters",
  "title": "面白い文字のデザインを見つけよう！",
  "aiTarget": "interesting lettering on an outdoor sign",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "stone_steps",
  "title": "石造りの階段を見つけよう！",
  "aiTarget": "stone stairs outdoors",
  "category": "街のアイテム",
  "difficulty": "hard"
 },
 {
  "id": "bike_art",
  "title": "自転車をモチーフにした看板や飾りを見つけよう！",
  "aiTarget": "a sign or ornament shaped like a bicycle",
  "category": "街のアイテム",
  "difficulty": "rare"
 },
 {
  "id": "local_manhole",
  "title": "ご当地デザインのマンホールを見つけよう！",
  "aiTarget": "a decorative manhole cover with a local illustration",
  "category": "街のアイテム",
  "difficulty": "hard"
 },
 {
  "id": "unusual_vending",
  "title": "珍しい商品を売る自動販売機を見つけよう！",
  "aiTarget": "an unusual vending machine selling distinctive products",
  "category": "街のアイテム",
  "difficulty": "rare"
 },
 {
  "id": "unusual_bench",
  "title": "変わった形のベンチを見つけよう！",
  "aiTarget": "an unusually shaped outdoor bench",
  "category": "街のアイテム",
  "difficulty": "hard"
 },
 {
  "id": "double_mirror",
  "title": "2枚並んだカーブミラーを見つけよう！",
  "aiTarget": "two convex traffic mirrors on a pole",
  "category": "街のアイテム",
  "difficulty": "hard"
 },
 {
  "id": "ornate_lamp",
  "title": "装飾のある街灯を見つけよう！",
  "aiTarget": "an ornate decorative outdoor street lamp",
  "category": "街のアイテム",
  "difficulty": "hard"
 },
 {
  "id": "crack_flower",
  "title": "コンクリートの隙間から咲く花を見つけよう！",
  "aiTarget": "a flower growing from a crack in concrete",
  "category": "小さな自然",
  "difficulty": "hard"
 },
 {
  "id": "tree_fence",
  "title": "柵を取り込むように成長した木を見つけよう！",
  "aiTarget": "a tree trunk growing around a metal fence",
  "category": "小さな自然",
  "difficulty": "rare"
 },
 {
  "id": "bird_sign",
  "title": "鳥をかたどった飾りを見つけよう！",
  "aiTarget": "a bird-shaped outdoor ornament",
  "category": "小さな自然",
  "difficulty": "hard"
 },
 {
  "id": "reused_planter",
  "title": "植木鉢以外のものを使った鉢植えを見つけよう！",
  "aiTarget": "a plant growing in a repurposed object such as a boot or teapot",
  "category": "小さな自然",
  "difficulty": "rare"
 },
 {
  "id": "two_leaves",
  "title": "色の異なる落ち葉が並ぶ風景を見つけよう！",
  "aiTarget": "fallen leaves of different colors side by side",
  "category": "小さな自然",
  "difficulty": "normal"
 },
 {
  "id": "blue_door",
  "title": "青い扉を見つけよう！",
  "aiTarget": "a blue outdoor door",
  "category": "色と形",
  "difficulty": "normal"
 },
 {
  "id": "yellow_sign",
  "title": "黄色い手書き看板を見つけよう！",
  "aiTarget": "a yellow handwritten outdoor sign",
  "category": "色と形",
  "difficulty": "rare"
 },
 {
  "id": "ivy_wall",
  "title": "植物に覆われた壁を見つけよう！",
  "aiTarget": "an exterior wall covered in ivy or climbing plants",
  "category": "色と形",
  "difficulty": "hard"
 },
 {
  "id": "pink_building",
  "title": "ピンク色の建物を見つけよう！",
  "aiTarget": "a pink building exterior",
  "category": "色と形",
  "difficulty": "hard"
 },
 {
  "id": "white_statue",
  "title": "白い石像を見つけよう！",
  "aiTarget": "a white stone statue outdoors",
  "category": "色と形",
  "difficulty": "hard"
 },
 {
  "id": "round_window",
  "title": "丸い窓を見つけよう！",
  "aiTarget": "a circular window on a building",
  "category": "色と形",
  "difficulty": "hard"
 },
 {
  "id": "triangle_roof",
  "title": "三角屋根の小さな建物を見つけよう！",
  "aiTarget": "a small building with a triangular pitched roof",
  "category": "色と形",
  "difficulty": "normal"
 },
 {
  "id": "striped_awning",
  "title": "しま模様の日よけを見つけよう！",
  "aiTarget": "a striped outdoor awning",
  "category": "色と形",
  "difficulty": "hard"
 },
 {
  "id": "old_bridge",
  "title": "石造りの橋を見つけよう！",
  "aiTarget": "a stone bridge outdoors",
  "category": "街の風景",
  "difficulty": "rare"
 },
 {
  "id": "rail_relic",
  "title": "保存された鉄道車両を見つけよう！",
  "aiTarget": "a preserved railway carriage on outdoor display",
  "category": "街の風景",
  "difficulty": "rare"
 },
 {
  "id": "park_detail",
  "title": "公園の個性的な遊具やオブジェを見つけよう！",
  "aiTarget": "an unusual playground structure or sculpture in a park",
  "category": "街の風景",
  "difficulty": "hard"
 },
 {
  "id": "old_marker",
  "title": "年代が刻まれた道しるべを見つけよう！",
  "aiTarget": "an outdoor stone waymarker with an inscribed year",
  "category": "街の風景",
  "difficulty": "rare"
 },
 {
  "id": "sky_frame",
  "title": "建物の隙間に切り取られた空を見つけよう！",
  "aiTarget": "sky framed by a narrow gap between buildings",
  "category": "写真の視点",
  "difficulty": "normal"
 },
 {
  "id": "round_post",
  "title": "昔ながらの丸型郵便ポストを見つけよう！",
  "aiTarget": "a cylindrical vintage Japanese red postbox",
  "category": "街のアイテム",
  "difficulty": "rare"
 },
 {
  "id": "hand_sign",
  "title": "手書きの看板を見つけよう！",
  "aiTarget": "a handwritten outdoor sign",
  "category": "街の歴史・文化",
  "difficulty": "normal"
 },
 {
  "id": "tobidashi",
  "title": "個性的な飛び出し坊やを見つけよう！",
  "aiTarget": "a Japanese child-shaped roadside safety sign",
  "category": "街のアイテム",
  "difficulty": "rare"
 },
 {
  "id": "enamel",
  "title": "昔懐かしいホーロー看板を見つけよう！",
  "aiTarget": "a vintage enamel advertising sign outdoors",
  "category": "街の歴史・文化",
  "difficulty": "rare"
 },
 {
  "id": "tanuki",
  "title": "たぬきの置物を見つけよう！",
  "aiTarget": "a Japanese tanuki ceramic statue outdoors",
  "category": "街の歴史・文化",
  "difficulty": "hard"
 },
 {
  "id": "phone_booth",
  "title": "公衆電話や電話ボックスを見つけよう！",
  "aiTarget": "a public payphone or telephone booth outdoors",
  "category": "街のアイテム",
  "difficulty": "hard"
 }
];
const MISSION_SCHEME='catalog-v1';
const PHOTO_LEVELS={normal:'NORMAL',hard:'HARD',rare:'RARE'};
function photoDifficulty(v){return ['normal','hard','rare'].includes(v)?v:'mixed';}
function missionDifficulty(g){return photoDifficulty(g?.photoDifficulty||g?.plan?.settings?.photoDifficulty);}
function missionDifficultyLabel(m){return PHOTO_LEVELS[missionTemplate(m.id)?.difficulty]||'旧お題';}
const MISSION_DECOYS=['an indoor kitchen','a plate of food','a person taking a selfie','an empty parking lot','a blank blurry image'];
function missionTemplate(id){return MISSION_CATALOG.find(m=>m.id===id);}
function missionWireId(id){const i=MISSION_CATALOG.findIndex(m=>m.id===id);return i<0?null:100+i;}
function missionFromWireId(i){return MISSION_CATALOG[i-100];}
// Cooperative achievement metadata is independent of private photos and local completion.
function coopMissionAchievements(g){const rows=new Map();if(g?.party?.mode!=='coop')return rows;for(const x of g.sharedStamps||[]){if(!x||x.kind!=='mission'||x.uid===g.party.uid||!/^mission_[0-9]{1,4}$/.test(x.key))continue;const wire=Number(x.key.slice(8));const m=g.missionScheme===MISSION_SCHEME?missionFromWireId(wire):g.missions?.[wire];if(m?.id)rows.set(m.id,{id:m.id,title:m.title});}return rows;}
function coopMissionDone(g,m){return !!m&&coopMissionAchievements(g).has(m.id);}
function coopMissionCount(g){const ids=new Set((g.missions||[]).filter(m=>m.found).map(m=>m.id));for(const id of coopMissionAchievements(g).keys())ids.add(id);return ids.size;}

function missionInstance(m){return {...m,unlocked:true,found:false,kind:'mission'};}
function regionMatches(m,spots){return !!m.spotType&&(spots||[]).some(s=>s.type===m.spotType&&Number.isFinite(s.lat)&&Number.isFinite(s.lon));}
function missionPool(g,except=null){const used=new Set((g.missions||[]).filter(m=>m!==except).map(m=>m.id));return MISSION_CATALOG.filter(m=>!m.retired&&!used.has(m.id)&&(!m.partyOnly||['coop','versus'].includes(g.party?.mode||g.partyMode)));}
function randomMission(pool,random=Math.random){return pool.length?pool[Math.min(pool.length-1,Math.floor(random()*pool.length))]:null;}
function drawMission(pool,mode,spots,random=Math.random){
 const levels=Object.keys(PHOTO_LEVELS).filter(d=>pool.some(m=>m.difficulty===d));
 if(!levels.length)return null;
 let level=mode;
 if(mode==='mixed'){
  const weights={normal:30,hard:50,rare:20};let r=random()*levels.reduce((n,d)=>n+weights[d],0);
  level=levels.at(-1);for(const d of levels){r-=weights[d];if(r<0){level=d;break;}}
 }else if(!levels.includes(level))return null;
 const tier=pool.filter(m=>m.difficulty===level),local=tier.filter(m=>regionMatches(m,spots));
 return randomMission(local.length&&random()<.65?local:tier,random);
}
function makeMissions(spots=spotSelection,random=Math.random,mode=photoDifficulty($('photoDifficulty').value),partyMode='solo'){
 const g={missions:[],partyMode};while(g.missions.length<3){const m=drawMission(missionPool(g),mode,spots,random);if(!m)break;g.missions.push(missionInstance(m));}return g.missions;
}
function missionEditable(g){return !g.party||g.missionScheme===MISSION_SCHEME;}
function changeMission(g,old,id){if(game!==g||g.finished||photoBusy||goalBusy||!missionEditable(g)||old?.found)return false;const pool=missionPool(g);const next=id?pool.find(m=>m.id===id):drawMission(pool,missionDifficulty(g),g.spots);if(!next)return false;if(old&&!g.missions.includes(old))return false;if(old?.photo&&!window.confirm('未確定の写真を破棄してお題を入れ替えますか？'))return false;if(old)g.missions[g.missions.indexOf(old)]=missionInstance(next);else{if(g.missions.filter(m=>!m.found).length>=3)return false;g.missions.push(missionInstance(next));}renderGame();return true;}
function missionPicker(g,old){const wrap=document.createElement('div');wrap.className='mission-tools';const pool=missionPool(g);const select=document.createElement('select');select.setAttribute('aria-label',old?'別のお題を選ぶ':'追加するお題を選ぶ');const placeholder=new Option('お題を自分で選ぶ…','');select.append(placeholder);for(const [level,label] of Object.entries(PHOTO_LEVELS)){const group=document.createElement('optgroup');group.label=label;for(const m of pool.filter(m=>m.difficulty===level))group.append(new Option(m.title+(regionMatches(m,g.spots)?'（周辺の地図情報あり）':''),m.id));select.append(group);}const choose=gameButton(old?'選んだお題に変更':'選んだお題を追加',()=>changeMission(g,old,select.value),'secondary');choose.disabled=true;select.disabled=photoBusy||goalBusy||!pool.length;select.onchange=()=>{choose.disabled=!select.value||photoBusy||goalBusy;};const shuffle=gameButton(old?'ランダムに入れ替える':'ランダムなお題を追加',()=>changeMission(g,old,null),'secondary');shuffle.disabled=photoBusy||goalBusy||!pool.some(m=>missionDifficulty(g)==='mixed'||m.difficulty===missionDifficulty(g));wrap.append(select,choose,shuffle);return wrap;}
let draftRecord=null,draftReady=false,draftDB=null,draftQueue=Promise.resolve(),saveSerial=0,goalBusy=false,pauseBusy=false,extraDraft=null;
function openDraftDB(){if(!draftDB)draftDB=new Promise((resolve,reject)=>{if(!window.indexedDB){reject(Error('IndexedDB unavailable'));return;}const req=indexedDB.open('yorimichi.adventures',1);req.onupgradeneeded=()=>req.result.createObjectStore('records');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Storage blocked'));});return draftDB;}
async function draftTransaction(mode,action){const db=await openDraftDB();return new Promise((resolve,reject)=>{const tx=db.transaction('records',mode);let req;try{req=action(tx.objectStore('records'));}catch(e){reject(e);return;}tx.oncomplete=()=>resolve(req?.result);tx.onerror=tx.onabort=()=>reject(tx.error||Error('Storage failure'));});}
function missionPhotos(m){return m.found?[...(m.photo?.preview?[{photo:m.photo,foundAt:m.foundAt,verification:m.verification}]:[]),...(Array.isArray(m.additionalPhotos)?m.additionalPhotos.filter(x=>x?.photo?.preview):[])]:[];}
function stampCount(g){return g.spots.filter(s=>s.found).length+(g.extras||[]).length+(g.missions||[]).filter(s=>s.found).reduce((n,m)=>n+Math.max(1,missionPhotos(m).length),0);}
function allStamps(g){return [...g.spots.filter(s=>s.found).map(s=>({...s,kind:'riddle',title:s.name||s.type||'名称未登録のスポット'})),...(g.extras||[]),...(g.missions||[]).filter(s=>s.found).flatMap(m=>[m,...missionPhotos(m).slice(m.photo?.preview?1:0).map(x=>({id:m.id,kind:'mission',title:m.title,photo:x.photo,foundAt:x.foundAt,verification:x.verification}))])].sort((a,b)=>a.foundAt-b.foundAt);}
function draftNotice(text){$('draftStatus').textContent=text;$('resultSaveStatus').textContent=text;$('resumeStatus').textContent=text;}
function refreshResume(){ $('resumeAdventure').hidden=!draftRecord;$('resumeAdventure').textContent=draftRecord?.finished?'前回の冒険結果を見る':'前回の冒険を再開する';$('newBtn').disabled=!draftReady; }
function queueDraft(g){if(!g?.plan)return Promise.resolve(false);const serial=++saveSerial;let snapshot;try{snapshot=structuredClone(g);}catch{draftNotice('保存できません。画面を閉じると記録が失われます。');return Promise.resolve(false);}draftRecord=snapshot;refreshResume();draftNotice('端末に保存中…');draftQueue=draftQueue.catch(()=>{}).then(async()=>{try{await draftTransaction('readwrite',o=>o.put(snapshot,'active'));if(serial===saveSerial)draftNotice('端末に保存済み');return true;}catch(e){if(serial===saveSerial)draftNotice('端末への保存に失敗しました。画面を閉じると記録が失われる可能性があります。');return false;}});return draftQueue;}
async function discardDraft(){const serial=++saveSerial;await draftQueue.catch(()=>{});try{await draftTransaction('readwrite',o=>o.delete('active'));if(serial===saveSerial){draftRecord=null;refreshResume();draftNotice('');}return true;}catch{draftNotice('記録を削除できませんでした。');return false;}}
function elapsedMinutes(g,now=Date.now()){return Math.max(0,Math.floor(((g.finished?.at||now)-g.started)/60000));}
function timeExpired(){return false;}
function goalDecision(g,p){if(g.plan.route.kind==='free')return 'none';if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||!Number.isFinite(p.accuracy)||p.accuracy<0||p.accuracy>50)return 'uncertain';const d=meters([p.lon,p.lat],[g.plan.points.goal.lon,g.plan.points.goal.lat]);if(planJourney(g.plan)==='loop'&&!g.loopDeparted){if(d>150){g.loopDeparted=true;void queueDraft(g);}else return 'not-departed';}return d<=80?'clear':'far';}
function tickGame(){if(!game||game.finished||document.hidden)return;const el=$('playClock'),value=`経過 ${elapsedMinutes(game)}分`;if(el.textContent!==value)el.textContent=value;}
function renderBook(el,g){el.replaceChildren();const stamps=allStamps(g);if(!stamps.length){el.append(gameText('p','まだ写真スタンプはありません。','tiny muted'));return;}for(const s of stamps){const card=document.createElement('figure');card.className='book-photo';if(s.photo?.preview){const img=document.createElement('img');img.src=s.photo.preview;img.alt=s.title||'写真スタンプ';card.append(img);}card.append(gameText('figcaption',s.title||s.name||'自由発見'),gameText('small',{riddle:'謎解き',free:'自由発見',mission:'ミッション'}[s.kind]||'発見','tiny muted'));el.append(card);}}
function makeExtraCard(g,s){const c=document.createElement('article');c.className='extra-card';c.append(gameText('h4',s.title));if(s.kind==='mission'){c.append(gameText('p',missionDifficultyLabel(s)+' ・ '+(s.category||missionTemplate(s.id)?.category||'写真ミッション')+(regionMatches(missionTemplate(s.id)||s,g.spots)?' ・ 周辺の地図情報あり':''),'tiny muted'));}if(s.kind==='mission'&&coopMissionDone(g,s))c.append(gameText('p',s.found?'仲間も達成済み':'仲間が達成済み！ 自分の写真も記録できます。','stamp-success'));if(s.found){c.append(gameText('p','写真スタンプ獲得','stamp-success'));if(s.kind==='mission')renderAdditionalMissionPhotos(c,g,s);return c;}if(s.kind==='mission'&&s.skipped){c.append(gameText('p','今回は見送りました。','tiny muted'),gameButton('もう一度挑戦する',()=>{s.skipped=false;renderGame();},'secondary'));if(missionEditable(g))c.append(missionPicker(g,s));return c;}const controls=document.createElement('div');controls.className='riddle-buttons';for(const capture of [true,false]){const input=document.createElement('input');input.type='file';input.accept='image/*';input.hidden=true;if(capture)input.setAttribute('capture','environment');input.onchange=()=>chooseExtra(g,s,input.files?.[0],capture);const b=gameButton(capture?(s.photo?'撮り直す':'写真を撮る'):'写真を選ぶ',()=>input.click(),capture?'primary':'secondary');b.disabled=photoBusy||goalBusy;controls.append(input,b);}c.append(controls);if(s.photo){const img=document.createElement('img');img.src=s.photo.preview;img.alt='選んだ写真';img.className='stamp-photo';c.append(img);if(s.kind==='free'){const input=document.createElement('input');input.type='text';input.maxLength=60;input.placeholder='発見の名前（任意）';input.value=s.label||'';input.oninput=()=>{s.label=input.value;};c.append(input);}const b=gameButton(s.kind==='free'?'写真スタンプを獲得':'AIでミッションを判定',()=>acceptExtra(g,s),'primary');b.disabled=photoBusy||goalBusy;if(s.kind!=='mission'||!missionSelfReport(s))c.append(b);if(s.kind==='mission'){const manual=gameButton(missionSelfReport(s)?'この発見を記録する':'自己申告で記録する',()=>manualExtra(g,s),'secondary');manual.disabled=photoBusy||goalBusy;c.append(manual);}}const status=gameText('p',s.message||(s.kind==='free'?'面白いと思ったものを撮影しよう。自己申告で獲得できます。':(missionSelfReport(s)?'自分の視点で見つけたものを記録しよう。AI判定は不要です。':'写真の種類をAIで推定します。特定の場所への移動は不要です。')),'tiny muted');status.id='extra-status-'+s.id;c.append(status);if(s.kind==='mission'){if(missionEditable(g))c.append(missionPicker(g,s));const skip=gameButton('今回は見送る',()=>{if(game!==g||photoBusy||goalBusy||s.found)return;s.skipped=true;renderGame();},'ghost');skip.disabled=photoBusy||goalBusy;c.append(skip);}return c;}
function missionSelfReport(m){return !!(m.subjective||missionTemplate(m.id)?.subjective);}
// Each accepted extra photo is independent; the original achievement is never reset.
function renderAdditionalMissionPhotos(c,g,m){
 const photos=missionPhotos(m);c.append(gameText('p',`${photos.length}枚の発見 ・ お題達成は1件`,'tiny muted'));
 const gallery=document.createElement('details');const summary=gameText('summary','発見した写真を見る');gallery.append(summary);const grid=document.createElement('div');grid.className='mission-photo-grid';for(const x of photos){const img=document.createElement('img');img.loading='lazy';img.src=x.photo.preview;img.alt=m.title;grid.append(img);}gallery.append(grid);const galleryWrap=document.createElement('div');galleryWrap.append(gallery);c.append(galleryWrap);
 const d=m.additionalDraft;const controls=document.createElement('div');controls.className='riddle-buttons';for(const camera of [true,false]){const input=document.createElement('input');input.type='file';input.accept='image/*';input.hidden=true;if(camera)input.setAttribute('capture','environment');input.onchange=()=>chooseAdditionalPhoto(g,m,input.files?.[0],camera);const b=gameButton(camera?'さらに写真を撮る':'写真を追加',()=>input.click(),camera?'primary':'secondary');b.disabled=photoBusy||goalBusy;controls.append(input,b);}c.append(controls);
 if(d?.photo){const img=document.createElement('img');img.src=d.photo.preview;img.alt='追加する写真';img.className='stamp-photo';c.append(img);if(!missionSelfReport(m)){const b=gameButton('AIで追加写真を判定',()=>acceptAdditionalPhoto(g,m,false),'primary');b.disabled=photoBusy||goalBusy;c.append(b);}const manual=gameButton(missionSelfReport(m)?'この発見を追加':'自己申告で追加',()=>acceptAdditionalPhoto(g,m,true),'secondary');manual.disabled=photoBusy||goalBusy;c.append(manual);const cancel=gameButton('追加を取り消す',()=>{if(game===g&&!photoBusy&&!goalBusy){delete m.additionalDraft;renderGame();}},'ghost');cancel.disabled=photoBusy||goalBusy;c.append(cancel);}
 if(d?.message){const status=gameText('p',d.message,'tiny muted');status.id='additional-status-'+m.id;status.setAttribute('role','status');c.append(status);}
}
async function chooseAdditionalPhoto(g,m,file,camera){if(!file||photoBusy||goalBusy||game!==g||g.finished||!m.found||!g.missions.includes(m))return;photoBusy=true;const d={message:'写真を読み込み中…'};m.additionalDraft=d;renderGame();try{const [photo,location]=await Promise.all([bounded(preparePhoto(file),20000),recordPhotoPosition(g,camera)]);if(game!==g||g.finished||m.additionalDraft!==d)return;if(location)photo.location=location;d.photo=photo;d.message='追加する写真を確認してください。';}catch(e){d.message=e.message||'画像を読み込めませんでした。';}finally{photoBusy=false;if(game)renderGame();}}
async function acceptAdditionalPhoto(g,m,manual){const d=m.additionalDraft;if(game!==g||g.finished||!m.found||!g.missions.includes(m)||!d?.photo||photoBusy||goalBusy)return;if(manual&&!missionSelfReport(m)&&!window.confirm('お題に合う写真として追加しますか？'))return;photoBusy=true;d.message=manual?'記録中…':'AI判定中…';renderGame();try{if(!manual&&!missionSelfReport(m)){const ai=await bounded(classifyPhoto(d.photo.blob,m,msg=>{if(game===g&&m.additionalDraft===d&&photoBusy){d.message=msg;const el=$('additional-status-'+m.id);if(el)el.textContent=msg;}}));if(ai.state!=='match'){d.message='AIでは一致を確認できませんでした。自己申告で追加できます。';return;}}if(game!==g||g.finished||m.additionalDraft!==d)return;const existing=missionPhotos(m);if(existing.some(x=>x.photo.preview===d.photo.preview)){d.message='同じ画像はすでに記録されています。別の写真を選んでください。';return;}const at=Math.max(Date.now(),...existing.map(x=>Number(x.foundAt)||0))+1;const {blob,...photo}=d.photo;(m.additionalPhotos||(m.additionalPhotos=[])).push({photo,foundAt:at,verification:manual||missionSelfReport(m)?'自己申告':'AI種別（推定）'});delete m.additionalDraft;}catch{d.message='追加できませんでした。再試行または自己申告で記録できます。';}finally{photoBusy=false;if(game)renderGame();}}
async function chooseExtra(g,s,file,fromCamera=false){if(!file||photoBusy||goalBusy||game!==g||g.finished||s.found)return;photoBusy=true;s.photo=null;s.message='写真を読み込み中…';renderGame();try{const [photo,location]=await Promise.all([bounded(preparePhoto(file),20000),recordPhotoPosition(g,fromCamera)]);if(location)photo.location=location;if(game===g&&!g.finished){s.photo=photo;s.message='写真を確認してください。';}}catch(e){s.message=e.message||'画像を読み込めませんでした。';}finally{photoBusy=false;if(game===g)renderGame();}}
function manualExtra(g,s){if(game!==g||g.finished||s.found||!s.photo||photoBusy||goalBusy)return;if(!missionSelfReport(s)&&!window.confirm('お題に合う写真として自己申告で記録しますか？'))return;s.found=true;s.foundAt=Date.now();s.verification='自己申告';s.message='スタンプ獲得！';renderGame();}
async function acceptExtra(g,s){if(game!==g||g.finished||s.found||!s.photo||photoBusy||goalBusy)return;if(timeExpired(g)){finishGame('expired');return;}photoBusy=true;let checking=true;s.message='判定中…';renderGame();try{const ai=s.kind==='mission'?await bounded(classifyPhoto(s.photo.blob,s,m=>{if(!checking||game!==g||!photoBusy||s.found)return;s.message=m;const el=$('extra-status-'+s.id);if(el)el.textContent=m;})):{state:'match'};if(game!==g||g.finished)return;if(timeExpired(g)){s.message='制限時間が終了しました。';return;}if(ai.state!=='match'){s.message=ai.state==='mismatch'?'AIではお題との一致を確認できませんでした。撮り直すか自己申告で記録できます。':'AIが十分に判別できませんでした。再試行か自己申告で記録できます。';return;}s.found=true;s.foundAt=Date.now();s.verification=s.kind==='free'?'自己申告':'AI種別（推定）';if(s.kind==='free'){g.extras.push({...s,title:s.label?.trim()||'自由発見 '+(g.extras.length+1)});extraDraft=null;}s.message='スタンプ獲得！';}catch{s.message='AI判定を利用できませんでした。再試行または自己申告で記録できます。';}finally{checking=false;photoBusy=false;if(game===g)renderGame();}}
function renderExtras(g){const root=$('extraCards');root.replaceChildren();if(!extraDraft)extraDraft={id:'free',kind:'free',title:'自由発見',unlocked:true,found:false};root.append(makeExtraCard(g,extraDraft));const heading=gameText('h3','今日の写真ミッション');heading.className='mission-heading';root.append(heading,gameText('p','達成後も写真を追加できます。お題達成数と写真数は別に記録します。','tiny muted'),gameText('p','見つからなくても大丈夫。好きなお題に挑戦しよう。地図情報のないお題は存在を保証しません。','tiny muted'));if(missionEditable(g)){const label=gameText('label','ランダム出題の難易度');label.htmlFor='activePhotoDifficulty';const sel=document.createElement('select');sel.id='activePhotoDifficulty';for(const [v,t] of Object.entries({mixed:'ミックス（NORMAL 30% / HARD 50% / RARE 20%）',...PHOTO_LEVELS}))sel.append(new Option(t,v));sel.value=missionDifficulty(g);sel.disabled=photoBusy||goalBusy;sel.onchange=()=>{g.photoDifficulty=photoDifficulty(sel.value);renderGame();};root.append(label,sel,gameText('p','次の入れ替え・追加から反映。達成済みのお題は変わりません。手動選択は全難易度から可能です。','tiny muted'));}root.append(gameText('p',`自分のミッション達成：${(g.missions||[]).filter(m=>m.found).length}件 ・ 自分の発見写真：${(g.missions||[]).reduce((n,m)=>n+missionPhotos(m).length,0)}枚`,'tiny muted'));if(g.party?.mode==='coop'){const remote=coopMissionAchievements(g),unlisted=[...remote.values()].filter(x=>!(g.missions||[]).some(m=>m.id===x.id));root.append(gameText('p',`ふたりで達成した写真ミッション：${coopMissionCount(g)}件（写真共有は任意）`,'stamp-success'));if(unlisted.length){root.append(gameText('h4','仲間が達成した別のお題'));for(const m of unlisted)root.append(gameText('p','✓ '+m.title,'tiny muted'));}}for(const m of g.missions||[])root.append(makeExtraCard(g,m));if(missionEditable(g)&&g.missions.filter(m=>!m.found).length<3&&missionPool(g).length)root.append(missionPicker(g,null));else if(!missionEditable(g))root.append(gameText('p','旧バージョンで作成した部屋では同期のためお題は固定です。新しい部屋で入れ替えを利用できます。','tiny muted'));renderBook($('stampBook'),g);}
const renderRiddleGame=renderGame;
renderGame=function(){if(!game||game.finished)return;renderRiddleGame();const g=game,n=stampCount(g);$('playProgress').textContent=`発見 ${n}件 / 目安 ${g.target}`;$('playMeter').style.width=`${Math.min(100,n/g.target*100)}%`;$('playTarget').textContent=`謎解き ${g.spots.filter(s=>s.found).length}/${g.spots.length} ・ 自由発見 ${g.extras.length} ・ ミッション ${g.party?.mode==='coop'?coopMissionCount(g)+'（共同）':g.missions.filter(s=>s.found).length}`;$('playComplete').hidden=!g.spots.length||g.spots.some(s=>!s.found&&!s.skipped&&!s.revealed);$('goalCondition').textContent='発見数に関係なく、いつでも冒険を終了できます。ゴールに着いても探索を続けられます。';$('finishEarly').textContent=g.goalArrival?'今日の冒険を終える（到着済み）':'ここで冒険を終える';$('goalArrivalNotice').hidden=!g.goalArrival;if(g.goalArrival)$('goalArrivalNotice').textContent='ゴール到着確認済み。探索を続けても、終了してもOK。';if(g.goalArrival)$('goalStatus').textContent=g.goalArrival.method==='gps'?'GPSで到着確認済み。探索を続けることもできます。':'自己申告で到着確認済み。探索を続けることもできます。';$('checkGoal').disabled=goalBusy||photoBusy;$('playExit').disabled=goalBusy||photoBusy;$('finishEarly').disabled=false;$('manualGoal').disabled=false;renderExtras(g);renderJourneyPlay(g);queueDraft(g);tickGame();};
// A pending riddle check must not award a stamp after the deadline.
const revealBeforeDeadline=revealPhotoSpot;
revealPhotoSpot=function(g,s,i){if(timeExpired(g)){s.photoState='hold';s.photoMessage='制限時間が終了しました。';return;}revealBeforeDeadline(g,s,i);};
async function checkGoal(){if(!game||game.plan.route.kind==='free'||goalBusy||photoBusy)return;const g=game;goalBusy=true;$('checkGoal').disabled=true;$('goalStatus').textContent='GPSでゴールへの到着を確認中…';try{const pos=await bounded(freshPhotoPosition(),15000);if(game!==g)return;const d=goalDecision(g,pos);if(d==='clear'){noteGoal(g,'gps');return;}if(g.goalArrival)return;$('goalStatus').textContent=d==='not-departed'?'周回開始後、出発地点から150m以上離れたことを確認してから戻ると自動到着判定できます。自己申告・任意終了も可能です。':d==='uncertain'?'GPS精度が不足しています。手動で到着を申告するか、ここで終了できます。':'ゴールから80mより離れています。ここで終了することもできます。';}catch{if(game===g)$('goalStatus').textContent='位置情報を確認できません。手動到着・任意終了が可能です。';}finally{goalBusy=false;if(game===g){$('checkGoal').disabled=false;tickGame();}}}
function noteGoal(g,method){if(game!==g||g.finished||g.plan.route.kind==='free')return;if(!g.goalArrival||method==='gps'&&g.goalArrival.method!=='gps'){g.goalArrival={method,at:Date.now()};void queueDraft(g);}$('goalStatus').textContent=g.goalArrival.method==='gps'?'ゴール付近への到着をGPSで確認しました。終了するか、探索を続けられます。':'ゴール到着を自己申告で記録しました。終了するか、探索を続けられます。';$('finishEarly').textContent='今日の冒険を終える（到着済み）';$('goalArrivalNotice').hidden=false;$('goalArrivalNotice').textContent='ゴール到着確認済み。探索を続けても、終了してもOK。';}
function observeGoalPosition(p){if(game&&!game.goalArrival&&goalDecision(game,p)==='clear')noteGoal(game,'gps');}
function leavePlay(){if(mapExpanded)expandMap(false);game=null;gameToken++;extraDraft=null;if(map&&gamePositionMarker)map.removeLayer(gamePositionMarker);gamePositionMarker=null;$('settingsBtn').hidden=false;moveMapToCompare(routeOptions.length>0);}
function showResult(g){screen('result');$('settingsBtn').hidden=false;$('resultOutcome').textContent={clear:g.goalArrival?.method==='manual'?'ゴール到着（自己申告）':'ゴール到着！',expired:'冒険の記録',early:'今日の冒険を終えました。'}[g.finished.reason]||'冒険の記録';$('resultRoute').textContent=journeyTitle(g.plan);const root=$('resultStats');root.replaceChildren();for(const [label,value] of [['発見',stampCount(g)+'個'],[g.plan.route.kind==='free'?'予定距離':'予定ルート距離',g.plan.route.kind==='free'?'設定なし':(g.plan.route.distance/1000).toFixed(2)+' km'],['経過時間',elapsedMinutes(g)+'分']]){const item=document.createElement('div');item.append(gameText('strong',value),gameText('small',label,'muted'));root.append(item);}renderBook($('resultBook'),g);}
function finishGame(reason){if(!game||game.finished)return;const g=game;window.walkRecorder?.suspend();g.finished={reason,at:Date.now()};queueDraft(g);leavePlay();showResult(g);}
async function pauseGame(){if(!game||photoBusy||goalBusy||pauseBusy)return false;const g=game;pauseBusy=true;window.walkRecorder?.suspend();try{const ok=await queueDraft(g);if(game!==g)return false;if(!ok&&!window.confirm('端末への保存に失敗しました。ホームに戻ると記録を失う可能性があります。戻りますか？'))return false;leavePlay();screen('home');refreshResume();return true;}finally{pauseBusy=false;if(game===g)window.walkRecorder?.resume();}}
exitGame=function(){if(!game)return true;pauseGame();return false;};
function resumeGame(g){if(g.finished){showResult(g);return;}if(!g.plan||!validRoute(g.plan.route))return;restore(g.plan);game=structuredClone(g);game.mode='all';game.rule='arrival';game.spots.forEach(s=>s.unlocked=true);gameToken++;extraDraft=null;for(const s of [...game.spots,...game.missions])if(['checking','preparing'].includes(s.photoState)){s.photoState=s.photo?'ready':'error';s.photoMessage='写真を確認して再試行してください。';}pick(null);$('spotDetails').open=false;$('playRoute').textContent=journeyTitle(savedPlan())+' ｜ '+(route.kind==='free'?'半径 '+(route.radius/1000)+' km':(route.distance/1000).toFixed(2)+' km');screen('play');$('settingsBtn').hidden=true;$('playMap').append($('mapFrame'));$('playStatus').textContent='前回の冒険を再開しました。';$('goalStatus').textContent='';$('playLocate').disabled=false;$('playLocationStatus').textContent='現在地を地図に表示できます。';if(!map)initMap();if(map){map.invalidateSize({pan:false});showRoute({type:'Feature',geometry:route.geometry,properties:{}},false);}renderGame();if(map&&game)requestAnimationFrame(()=>{if(game){map.invalidateSize({pan:false});fitRoute();}});}
const openNewSetup=$('newBtn').onclick;
$('newBtn').onclick=async()=>{if(!draftReady)return;if(draftRecord){if(!window.confirm('前回の一時記録を削除して新しい冒険を始めますか？ 履歴に保存済みの記録は残ります。'))return;if(!await discardDraft())return;}openNewSetup();};
$('homeBtn').onclick=()=>{if(game){pauseGame();return;}screen('home');refreshResume();};
$('playExit').onclick=pauseGame;$('checkGoal').onclick=checkGoal;$('manualGoal').onclick=()=>{if(game&&window.confirm('ゴールに到着したことを自己申告しますか？'))noteGoal(game,'manual');};function requestFinish(){if(!game||game.finished)return;const message=(photoBusy?'判定・読み込み中の未確定写真は含まれません。':'')+'今日の冒険を終えますか？ 発見済みの写真は結果に残ります。';if(window.confirm(message))finishGame(game.goalArrival?'clear':'early');}
$('finishEarly').onclick=requestFinish;$('finishTop').onclick=requestFinish;
$('resumeAdventure').onclick=()=>{if(draftRecord&&!game)resumeGame(draftRecord);};$('resultHome').onclick=()=>{screen('home');refreshResume();};$('discardResult').onclick=async()=>{if(window.confirm('今回の写真と記録を削除しますか？')&&await discardDraft())screen('home');};

// Ver.0.9.3: three journey types; free mode has no planned line or destination.
function journeyMode(){return ['loop','free'].includes($('journeyMode').value)?$('journeyMode').value:'destination';}
function planJourney(p){return p?.route?.kind==='free'?'free':p?.settings?.journeyMode==='loop'?'loop':'destination';}
function journeyModeLabel(m){return {destination:'目的地まで寄り道',loop:'ぐるっと一周',free:'気ままに散策'}[m];}
function journeyTitle(p){const a=p.points.start.name;return planJourney(p)==='free'?a+' 周辺 ｜ 自由散策':planJourney(p)==='loop'?a+' ｜ ぐるっと一周':a+' → '+p.points.goal.name;}
function journeyRouteLabel(r){return r.kind==='free'?`自由散策：半径 ${r.radius/1000} km（予定距離なし）`:`${journeyMode()==='loop'?'周回':'徒歩'}ルート：約 ${(r.distance/1000).toFixed(2)} km ・ 約 ${Math.ceil(r.time/60)} 分`;}
function syncJourneyGoal(){if(journeyMode()!=='destination'){points.goal=points.start?{...points.start,name:journeyMode()==='loop'?points.start.name:'目的地なし'}:null;renderPoint('goal');}}
function syncJourneyUI(){const m=journeyMode(),dest=m==='destination';$('goalStep').hidden=$('pickGoal').hidden=!dest;$('loopSettings').hidden=m!=='loop';$('freeSettings').hidden=m!=='free';$('walkDistanceSettings').hidden=!dest;$('detourLabel').hidden=$('detour').hidden=$('detourHelp').hidden=m==='free';$('goalLegend').hidden=!dest;$('routeLegend').hidden=m==='free';$('journeyHelp').textContent=dest?'出発地点とゴールを選びます。':m==='loop'?'出発地点に戻る徒歩ルートを探します。':'目的地を決めず、周辺を自由に歩きます。';$('spotIntro').textContent=m==='free'?'探索範囲を設定してから周辺の実在スポットを探します。':'徒歩ルートを取得してから、条件に合う実在スポットを探します。';}
function changeJourney(){searches.goal++;points.goal=null;$('goalQuery').value='';$('goalResults').hidden=true;$('goalResults').replaceChildren();renderPoint('goal');syncJourneyGoal();invalidateRoute();syncJourneyUI();refreshMarkers();pick(points.start?null:'start');updateButtons();}
function ringPoint(a,r,b){const theta=b*Math.PI/180;return {lat:a.lat+Math.cos(theta)*r/111195,lon:a.lon+Math.sin(theta)*r/(111195*Math.max(.1,Math.cos(a.lat*rad)))};}
function loopOverlap(r){const path=routeSegments(r.geometry);if(!path.total)return 1;const n=Math.min(120,Math.max(12,Math.ceil(path.total/15)));const spacing=path.total/n;const ps=Array.from({length:n+1},(_,i)=>{const at=path.total*i/n,seg=path.segments.find(x=>at<=x.offset+x.len)||path.segments.at(-1);const t=Math.max(0,Math.min(1,(at-seg.offset)/seg.len));return [seg.a[0]+(seg.b[0]-seg.a[0])*t,seg.a[1]+(seg.b[1]-seg.a[1])*t];});let repeated=0;const gap=Math.max(3,Math.ceil(45/spacing)),near=Math.max(18,spacing*.65);for(let i=0;i<ps.length;i++){if(ps.slice(0,Math.max(0,i-gap)).some(p=>meters(p,ps[i])<near))repeated++;}return repeated/ps.length;}
function closedLoop(r,a){const path=routeSegments(r.geometry);return path.segments.length>1&&meters(path.segments[0].a,[a.lon,a.lat])<=120&&meters(path.segments.at(-1).b,[a.lon,a.lat])<=120&&loopOverlap(r)<.38;}
function useLoopChoice(i){const opt=loopChoices[i];if(!opt)return;invalidateSpots();route=baseRoute=opt;$('loopChoice').value=String(i);$('loopChoiceNote').textContent=`希望距離との差 ${Math.abs(opt.distance/1000-Number($('loopKm').value)).toFixed(2)} km。実際の通行状況を優先してください。`;$('routeInfo').textContent=journeyRouteLabel(route);$('routeInfo').hidden=false;pick(null);if(map)showRoute({type:'Feature',geometry:route.geometry,properties:{}});updateButtons();}
async function prepareOtherJourney(){if(!points.start||loopBusy)return;const m=journeyMode();if(m==='loop'&&!$('loopKm').reportValidity())return;if(m==='loop'&&!key){$('routeStatus').textContent='APIキーを確認してください。';return;}invalidateRoute();syncJourneyGoal();refreshMarkers();const a={...points.start},epoch=routeEpoch;if(m==='free'){const c=[a.lon,a.lat];route=baseRoute={kind:'free',radius:Number($('freeRadius').value),distance:0,time:0,geometry:{type:'LineString',coordinates:[c,c.slice()]}};$('routeInfo').textContent=journeyRouteLabel(route);$('routeInfo').hidden=false;$('routeStatus').textContent='ルート・ゴールはありません。探索スポットの検索は任意です。';pick(null);if(map)showRoute({type:'Feature',geometry:route.geometry,properties:{}});updateButtons();return;}
 loopBusy=true;updateButtons();const target=Number($('loopKm').value)*1000;const results=[];let error='';for(let i=0;i<4;i++){if(epoch!==routeEpoch)return;$('routeStatus').textContent=`周回候補を検索中… ${i+1}/4`;const angle=i*90;try{const r=await requestVia([ringPoint(a,target/4.6,angle),ringPoint(a,target/4.6,angle+120)]);if(epoch!==routeEpoch)return;if(closedLoop(r,a)&&!results.some(x=>sameRoute(x,r)))results.push(r);}catch(e){error=e.message;if(/HTTP (401|403|429)/.test(error))break;}}
 if(epoch!==routeEpoch)return;loopBusy=false;loopChoices=results.sort((x,y)=>(Math.abs(x.distance-target)+target*loopOverlap(x))-(Math.abs(y.distance-target)+target*loopOverlap(y))).slice(0,3);if(!loopChoices.length){$('routeStatus').textContent='周回ルートを取得できませんでした。出発地点・距離を変更するか、自由散策を選んでください。'+(error?'（'+error+'）':'');updateButtons();return;}$('loopChoice').replaceChildren(...loopChoices.map((r,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=`候補 ${i+1} ｜ ${(r.distance/1000).toFixed(2)} km / ${Math.ceil(r.time/60)} 分`;return o;}));$('loopChoiceWrap').hidden=false;useLoopChoice(0);$('routeStatus').textContent=`周回候補 ${loopChoices.length} 件。折り返しの重複が少なく希望距離に近い候補を優先しました。`;
}
async function discoverOtherSpots(){if(!route||!key||spotBusy||optionBusy)return;const r=route,m=journeyMode(),enabled=[...$('categories').querySelectorAll('input:checked')].map(e=>e.value);if(!enabled.length){$('spotStatus').textContent='スポットの種類を選んでください。';return;}const detour=m==='free'?r.radius:Number($('detour').value),count=Number($('count').value),path=m==='free'?{center:[points.start.lon,points.start.lat],total:r.radius}:routeSegments(r.geometry);const samples=m==='free'?[{lon:points.start.lon,lat:points.start.lat,radius:r.radius}]:corridorSamples(path,detour);invalidateSpots();const epoch=spotEpoch;spotBusy=true;updateSpotButton();updateButtons();let rows=[],failed=0,limited=0,lastError='';const categories=[...new Set(enabled.flatMap(g=>spotGroups[g]||[]))].join(',');for(let i=0;i<samples.length;i++){if(epoch!==spotEpoch)return;const p=samples[i];$('spotStatus').textContent=`周辺を検索中… ${i+1}/${samples.length}`;try{const data=await request('places',{categories,filter:`circle:${p.lon},${p.lat},${p.radius}`,bias:`proximity:${p.lon},${p.lat}`,lang:'ja',limit:100},'v2');if(epoch!==spotEpoch)return;const found=placesRows(data);if(found.length>=100)limited++;rows.push(...found);}catch(e){if(epoch!==spotEpoch)return;failed++;lastError=e.message;if(/HTTP (401|403|429)/.test(lastError)){failed=samples.length;break;}}}if(epoch!==spotEpoch)return;if(failed===samples.length){spotBusy=false;updateSpotButton();updateButtons();$('spotStatus').textContent='スポット検索に失敗しました。写真ミッションだけで開始できます。'+lastError;return;}spotCandidates=buildCandidates(rows,path,detour,enabled,[points.start]);$('spotStatus').textContent='候補の資料を確認中…';await enrichSpotCandidates(spotCandidates,epoch);if(epoch!==spotEpoch)return;spotBusy=false;spotSelection=selectSpots(spotCandidates,count,path.total);spotMeta={detour,enabled,count,samples:samples.length,failed,limited,candidateCount:spotCandidates.length};renderSpots(false);if(map)fitRoute();$('spotStatus').textContent=`確認できた候補 ${spotSelection.length} 件。`+(failed?'一部の範囲は取得できませんでした。':'')+(limited?'検索結果が上限に達しました。':'')+' 現存・公開状況は保証されません。';updateSpotButton();updateButtons();}
function renderJourneyPlay(g){const free=planJourney(g.plan)==='free';$('checkGoal').hidden=$('manualGoal').hidden=free;$('goalHeading').textContent=free?'今日の冒険を終える。':'ゴールに着いたら。';$('goalCondition').textContent=free?'自由散策にゴールはありません。いつでも冒険を終了できます。':planJourney(g.plan)==='loop'?'出発地点に戻るとゴール。途中でも終了できます。':'発見数に関係なく、いつでも冒険を終了できます。ゴールに着いても探索を続けられます。';$('completeHelp').textContent=free?'自由発見や写真ミッションも楽しめます。':'自由発見や写真ミッションも楽しめます。ゴールに着いたら到着確認をしてください。';document.querySelector('[data-walk="goal"]').hidden=free;$('walkNav').classList.toggle('free-journey',free);}
$('journeyMode').addEventListener('change',changeJourney);$('loopKm').addEventListener('input',()=>{if(journeyMode()==='loop'){invalidateRoute();updateButtons();}});$('freeRadius').addEventListener('change',()=>{if(journeyMode()==='free'){invalidateRoute();updateButtons();}});$('loopChoice').onchange=()=>useLoopChoice(Number($('loopChoice').value));

// Initialize only after all extensions are defined.
restore();syncFields();updateButtons();refreshResume();
(async()=>{try{const stored=await draftTransaction('readonly',o=>o.get('active'));if(stored?.plan&&Array.isArray(stored.spots)&&Array.isArray(stored.missions))draftRecord=stored;}catch{draftNotice('端末保存を利用できません。ブラウザの設定をご確認ください。');}finally{draftReady=true;refreshResume();}})();
setInterval(tickGame,1000);
