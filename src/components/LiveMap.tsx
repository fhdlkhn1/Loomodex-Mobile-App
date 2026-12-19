import React, { useMemo, useRef, useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { WebView } from 'react-native-webview';
import { LMX, sans } from '../theme';
import { Icon, IconName } from '../Icon';
import { t, getLanguage } from '../i18n';

export interface LatLng { lat: number; lng: number; }

/** A labelled pin that is shown on the map but not part of the driving route. */
export interface MapPin { lat?: number | null; lng?: number | null; label?: string; color?: string; kind?: PinKind; }

export type PinKind = 'store' | 'customer' | 'driver';

/** One turn-by-turn instruction of the driving route. */
export interface NavStep { text: string; distance: string; maneuver?: string; }

/** Live guidance computed on every driver position (in-app navigation). */
export interface NavProgress {
  /** Index of the step being driven. */
  index: number;
  /** Next manoeuvre ("Tournez à droite sur …"), or '' when the next point is the destination. */
  next: string;
  maneuver: string;
  /** Metres to that manoeuvre (or to the destination). */
  distM: number;
  /** True while the driver is away from the route (a new route is being calculated). */
  offRoute: boolean;
  /** Last step: the destination is ahead. */
  arriving: boolean;
}

/** Route / map health, reported by the map so screens can show a clear message + "Retry". */
export type RouteStatus =
  | { kind: 'ok' }
  /** Road route unavailable — a straight line is drawn. reason = Google status (REQUEST_DENIED, ZERO_RESULTS…). */
  | { kind: 'fallback'; reason: string; km: number }
  /** The destination address could not be located. */
  | { kind: 'nodest' }
  /** Google Maps itself failed: 'auth' = key refused / billing, 'load' = no connection. */
  | { kind: 'map-error'; reason: 'auth' | 'load' };

/** Pin colours shared by every map (legend + markers). */
export const PIN_COLOR = { store: '#FF7A00', customer: '#10B981', driver: '#1E6BFF' } as const;

const kindOf = (color?: string, kind?: PinKind): PinKind =>
  kind ?? (color === PIN_COLOR.store ? 'store' : color === PIN_COLOR.driver ? 'driver' : 'customer');

interface LiveMapProps {
  mapsKey: string;
  driver: LatLng | null;
  /** Driver's direction in degrees (0 = north). Optional: computed from the movement otherwise. */
  driverHeading?: number | null;
  /** Duration of the glide to a new driver position (ms) — about the time between two updates. */
  glideMs?: number;
  destination: { lat?: number | null; lng?: number | null; address?: string; city?: string };
  height?: number;
  /** Name shown on the destination pin (e.g. the store name). */
  destinationLabel?: string;
  /** Destination pin colour (default green = customer); also picks the icon (store / house). */
  destinationColor?: string;
  destinationKind?: PinKind;
  /** Third pin (e.g. the store once the parcel is picked up, or the customer before pickup). */
  extra?: MapPin | null;
  /** Name shown when the driver pin is tapped. */
  driverLabel?: string;
  onEta?: (eta: { duration: string; distance: string; steps?: NavStep[]; durationSec?: number; distanceM?: number }) => void;
  onRouteStatus?: (status: RouteStatus) => void;
  /** Live guidance (in-app navigation): next manoeuvre + distance, off-route. */
  onNav?: (p: NavProgress) => void;
  /** Change this number to re-centre the map on the route (e.g. a "Recentrer" button). */
  recenterKey?: number;
  /** Keep the map centred on the driver, zoomed in (in-app navigation). */
  follow?: boolean;
  /** Corner radius / border (full-screen navigation uses false). */
  rounded?: boolean;
  /** Finger on (true) / off (false) the map — the screen pauses its own scrolling meanwhile. */
  onTouchActive?: (active: boolean) => void;
}

const has = (p?: { lat?: number | null; lng?: number | null } | null): p is { lat: number; lng: number } =>
  !!p && typeof p.lat === 'number' && typeof p.lng === 'number';

/**
 * Google Maps live tracking in a WebView (Expo Go compatible).
 *  - Motorbike icon that glides to each new position and turns with the driver's direction;
 *    storefront icon for the store, house icon for the customer.
 *  - Road route (Google Directions) recalculated only when needed (every 60 s, or when the
 *    driver leaves it) and trimmed as the driver advances — remaining distance and arrival time
 *    are updated on every position without new Google requests.
 *  - Live guidance for the in-app navigation (onNav): next manoeuvre, distance, off-route.
 * Position changes are injected so the map never reloads.
 */
export function LiveMap({ mapsKey, driver, driverHeading, glideMs = 1200, destination, height = 240, destinationLabel, destinationColor, destinationKind, extra, driverLabel, onEta, onRouteStatus, onNav, recenterKey, follow = false, rounded = true, onTouchActive }: LiveMapProps) {
  const ref = useRef<WebView>(null);
  // Bumped when the system kills the WebView renderer (memory pressure) → remount the map
  // instead of letting Android close the whole app.
  const [renderKey, setRenderKey] = useState(0);
  const latest = useRef({ driver, destination, extra, driverHeading });
  latest.current = { driver, destination, extra, driverHeading };

  const html = useMemo(() => buildHtml(mapsKey, latest.current.driver, latest.current.destination, {
    destLabel: destinationLabel, destKind: kindOf(destinationColor, destinationKind),
    extra: latest.current.extra ?? null,
    extraKind: latest.current.extra ? kindOf(latest.current.extra.color, latest.current.extra.kind) : 'store',
    driverTitle: driverLabel || t('Livreur'), destTitle: t('Destination'),
    lang: getLanguage(), follow,
  }), [mapsKey, renderKey]);

  const hd = (h?: number | null) => (typeof h === 'number' && isFinite(h) && h > 0 ? h : -1);

  // Once the page has loaded, send the current positions again: the GPS watch only reports
  // movement, so a standing driver would otherwise stay off a freshly (re)loaded map.
  const onLoadEnd = () => {
    const { driver: d, destination: dest, extra: x, driverHeading: h } = latest.current;
    const js: string[] = [];
    if (d) js.push(`window.lmxUpdateDriver && window.lmxUpdateDriver(${d.lat}, ${d.lng}, ${hd(h)}, 0);`);
    if (has(dest)) js.push(`window.lmxUpdateDest && window.lmxUpdateDest(${dest.lat}, ${dest.lng});`);
    if (has(x)) js.push(`window.lmxUpdateExtra && window.lmxUpdateExtra(${x.lat}, ${x.lng});`);
    if (js.length && ref.current) ref.current.injectJavaScript(js.join(' ') + ' true;');
  };
  // Stable source object — prevents the WebView from reloading the map on every re-render (polling)
  const source = useMemo(() => ({ html }), [html]);

  useEffect(() => {
    if (driver && ref.current) {
      ref.current.injectJavaScript(`window.lmxUpdateDriver && window.lmxUpdateDriver(${driver.lat}, ${driver.lng}, ${hd(driverHeading)}, ${Math.max(0, glideMs)}); true;`);
    }
  }, [driver?.lat, driver?.lng, driverHeading]);

  // Update destination (e.g. customer's live location changes) without reload
  useEffect(() => {
    if (destination?.lat != null && destination?.lng != null && ref.current) {
      ref.current.injectJavaScript(`window.lmxUpdateDest && window.lmxUpdateDest(${destination.lat}, ${destination.lng}); true;`);
    }
  }, [destination?.lat, destination?.lng]);

  useEffect(() => {
    if (has(extra) && ref.current) {
      ref.current.injectJavaScript(`window.lmxUpdateExtra && window.lmxUpdateExtra(${extra.lat}, ${extra.lng}); true;`);
    }
  }, [extra?.lat, extra?.lng]);

  useEffect(() => {
    if (recenterKey && ref.current) ref.current.injectJavaScript(`window.lmxRecenter && window.lmxRecenter(); true;`);
  }, [recenterKey]);

  return (
    <View style={[{ height, overflow: 'hidden', backgroundColor: '#EAE6DA' }, rounded && { borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border }]}
      onTouchStart={onTouchActive ? () => onTouchActive(true) : undefined}
      onTouchEnd={onTouchActive ? () => onTouchActive(false) : undefined}
      onTouchCancel={onTouchActive ? () => onTouchActive(false) : undefined}>
      <WebView
        nestedScrollEnabled
        key={renderKey}
        ref={ref}
        originWhitelist={['*']}
        source={source}
        style={{ flex: 1, backgroundColor: 'transparent' }}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        setSupportMultipleWindows={false}
        onLoadEnd={onLoadEnd}
        onRenderProcessGone={() => setRenderKey(k => k + 1)}
        onContentProcessDidTerminate={() => setRenderKey(k => k + 1)}
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data);
            if (msg?.type === 'eta' && onEta) onEta({ duration: msg.duration, distance: msg.distance, steps: msg.steps, durationSec: msg.durationSec, distanceM: msg.distanceM });
            else if (msg?.type === 'nav' && onNav) onNav({ index: msg.index, next: msg.next, maneuver: msg.maneuver || '', distM: msg.distM, offRoute: !!msg.offRoute, arriving: !!msg.arriving });
            else if (msg?.type === 'route' && onRouteStatus) {
              if (msg.status === 'ok') onRouteStatus({ kind: 'ok' });
              else if (msg.status === 'nodest') onRouteStatus({ kind: 'nodest' });
              else onRouteStatus({ kind: 'fallback', reason: String(msg.reason || ''), km: Number(msg.km) || 0 });
            } else if (msg?.type === 'maperror' && onRouteStatus) {
              onRouteStatus({ kind: 'map-error', reason: msg.reason === 'auth' ? 'auth' : 'load' });
            }
          } catch {}
        }}
      />
    </View>
  );
}

const LEGEND_ICON: Record<PinKind, IconName> = { store: 'storefront', customer: 'home', driver: 'arrowU' };

/** Legend for a map: one chip per pin actually shown, with the pin's icon. */
export function MapLegend({ items, boxed = false }: { items: { color: string; label: string; kind?: PinKind }[]; boxed?: boolean }) {
  if (!items.length) return null;
  return (
    <View style={[{ flexDirection: boxed ? 'column' : 'row', flexWrap: 'wrap', gap: boxed ? 5 : 12, paddingHorizontal: 4 },
      boxed && { backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1, borderColor: LMX.border }]}>
      {items.map(it => (
        <View key={it.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 18, height: 18, borderRadius: 5, backgroundColor: it.color, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={LEGEND_ICON[kindOf(it.color, it.kind)]} size={11} color="#fff" strokeWidth={2} />
          </View>
          <Text style={{ fontSize: 11, color: LMX.ink70, fontFamily: sans(500) }}>{it.label}</Text>
        </View>
      ))}
    </View>
  );
}

const js = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

function buildHtml(key: string, driver: LatLng | null, dest: LiveMapProps['destination'], o: {
  destLabel?: string; destKind: PinKind; extra: MapPin | null; extraKind: PinKind; driverTitle: string; destTitle: string; lang: string; follow: boolean;
}): string {
  // Only geocode when there is an actual address to look up (no pin and no address = no destination pin).
  const destAddress = (dest.address || dest.city) ? `${dest.address ?? ''} ${dest.city ?? 'Conakry'}, Guinée`.trim() : '';
  const d = driver ? `{lat:${driver.lat},lng:${driver.lng}}` : 'null';
  const destLL = has(dest) ? `{lat:${dest.lat},lng:${dest.lng}}` : 'null';
  const extraLL = has(o.extra) ? `{lat:${o.extra.lat},lng:${o.extra.lng}}` : 'null';
  return `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>html,body,#map{height:100%;margin:0;padding:0;background:#EAE6DA}</style>
</head><body>
<div id="map"></div>
<script>
  var map, driverMarker, destMarker, extraMarker, dirSvc, routeLine, fallbackLine;
  var DRIVER = ${d};
  var DEST_LL = ${destLL};
  var EXTRA_LL = ${extraLL};
  var DEST_ADDR = ${js(destAddress)};
  var DEST_LABEL = ${js(o.destLabel ?? '')};
  var DEST_KIND = ${js(o.destKind)};
  var EXTRA_LABEL = ${js(o.extra?.label ?? '')};
  var EXTRA_KIND = ${js(o.extraKind)};
  var DRIVER_TITLE = ${js(o.driverTitle)};
  var DEST_TITLE = ${js(o.destTitle)};
  var LANG = ${js(o.lang)};
  var FOLLOW = ${o.follow ? 'true' : 'false'};
  var C = { store:'${PIN_COLOR.store}', customer:'${PIN_COLOR.customer}', driver:'${PIN_COLOR.driver}' };
  var CONAKRY = {lat:9.6412,lng:-13.5784};
  var useFallback = false;   // Directions unavailable (billing / quota / denied): straight line
  var userMoved = false;     // the viewer panned the map: stop auto-fitting until "recentre"
  var fitted = false;
  var heading = 0, lastIconHeading = -999, anim = null;
  // Current road route: points, cumulative metres, total metres / seconds, steps (end index, text).
  var R = null, lastDir = 0, lastDirFrom = null, nearIdx = 0, routing = false;

  function post(o){ try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(o)); } catch(e){} }
  window.gm_authFailure = function(){ post({type:'maperror', reason:'auth'}); };
  function stepText(html){
    return String(html||'').replace(/<div[^>]*>/g,' — ').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\\s+/g,' ').trim();
  }
  function esc(s){ return String(s).replace(/[<>&]/g,''); }

  // ── geometry (no Google geometry library needed) ──
  function ll(p){ return typeof p.lat === 'function' ? {lat:p.lat(), lng:p.lng()} : p; }
  function meters(a, b){
    a = ll(a); b = ll(b);
    var Rr=6371000, toR=Math.PI/180, dLat=(b.lat-a.lat)*toR, dLng=(b.lng-a.lng)*toR;
    var h=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(a.lat*toR)*Math.cos(b.lat*toR)*Math.sin(dLng/2)*Math.sin(dLng/2);
    return 2*Rr*Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(a, b){
    a = ll(a); b = ll(b);
    var toR=Math.PI/180, y=Math.sin((b.lng-a.lng)*toR)*Math.cos(b.lat*toR);
    var x=Math.cos(a.lat*toR)*Math.sin(b.lat*toR)-Math.sin(a.lat*toR)*Math.cos(b.lat*toR)*Math.cos((b.lng-a.lng)*toR);
    return (Math.atan2(y,x)*180/Math.PI+360)%360;
  }
  function fmtDist(m){
    if(m < 1000) return (Math.max(10, Math.round(m/10)*10))+' m';
    var km = (m/1000).toFixed(m < 10000 ? 1 : 0);
    return (LANG==='en' ? km : km.replace('.', ','))+' km';
  }
  function fmtDur(s){
    var min = Math.max(1, Math.round(s/60));
    if(min < 60) return min+' min';
    var h = Math.floor(min/60), r = min%60;
    return h+' h '+(r<10?'0':'')+r;
  }

  // ── icons (SVG) ──
  function svgUrl(svg){ return 'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(svg); }
  // Illustrated markers (shop / rider / house) with a white label bubble on top, anchored at the
  // bottom centre. Canvas 92 × 104: bubble 0–28, picture 32–100.
  var LBL = LANG==='en' ? { store:'Store', driver:'Driver', customer:'Customer' } : { store:'Magasin', driver:'Livreur', customer:'Client' };
  function bubble(text){
    var w = Math.max(58, text.length*8.6+22), x = (92-w)/2;
    return '<rect x="'+x+'" y="2" width="'+w+'" height="24" rx="12" fill="#fff" stroke="#E2E6EE"/>'
      + '<path d="M40 25 L46 31 L52 25 Z" fill="#fff"/>'
      + '<text x="46" y="18.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="13" fill="#0F1620">'+text+'</text>';
  }
  function marker(inner, label){
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="92" height="104" viewBox="0 0 92 104">'
      + '<ellipse cx="46" cy="99" rx="22" ry="4" fill="#000" fill-opacity="0.18"/>'
      + bubble(label) + inner + '</svg>';
    return { url: svgUrl(s), scaledSize: new google.maps.Size(80,90), anchor: new google.maps.Point(40,87) };
  }
  function storeArt(){
    var stripes = '';
    for(var i=0;i<8;i++){ stripes += '<rect x="'+(18+i*7)+'" y="48" width="7" height="13" fill="'+(i%2?'#FFFFFF':'#FF7A00')+'"/>'; }
    var scallops = '';
    for(var j=0;j<8;j++){ scallops += '<circle cx="'+(21.5+j*7)+'" cy="61" r="3.5" fill="'+(j%2?'#FFFFFF':'#FF7A00')+'"/>'; }
    return '<rect x="20" y="58" width="52" height="38" rx="2" fill="#FFE4C4" stroke="#E07B1F" stroke-width="1.5"/>'
      + '<rect x="16" y="40" width="60" height="9" rx="2" fill="#8A4B1F"/>'
      + stripes + scallops
      + '<rect x="25" y="68" width="20" height="16" rx="1.5" fill="#7CC8F5" stroke="#fff" stroke-width="2"/>'
      + '<rect x="51" y="68" width="15" height="28" rx="1.5" fill="#F0822F"/>'
      + '<circle cx="63" cy="83" r="1.3" fill="#7A3A10"/>'
      + '<rect x="14" y="95" width="64" height="3" rx="1.5" fill="#C9C1B5"/>';
  }
  function houseArt(){
    return '<circle cx="20" cy="88" r="8" fill="#3FA34D"/><circle cx="72" cy="88" r="8" fill="#3FA34D"/>'
      + '<circle cx="26" cy="91" r="6" fill="#56BE5F"/><circle cx="66" cy="91" r="6" fill="#56BE5F"/>'
      + '<rect x="62" y="40" width="7" height="14" fill="#B5652B"/>'
      + '<rect x="26" y="62" width="40" height="34" fill="#FBEBCB" stroke="#D9B98A" stroke-width="1.2"/>'
      + '<path d="M18 64 L46 38 L74 64 Z" fill="#43B04A" stroke="#2F8A37" stroke-width="2" stroke-linejoin="round"/>'
      + '<rect x="40" y="76" width="12" height="20" rx="1.5" fill="#9A5B2A"/>'
      + '<rect x="29" y="70" width="9" height="9" fill="#8FD0F5" stroke="#fff" stroke-width="1.5"/>'
      + '<rect x="55" y="70" width="9" height="9" fill="#8FD0F5" stroke="#fff" stroke-width="1.5"/>';
  }
  // Rider on a motorbike with a delivery box, drawn facing right; mirrored when heading west.
  function riderArt(left){
    var g = '<circle cx="28" cy="88" r="9" fill="#1F2937"/><circle cx="28" cy="88" r="4" fill="#9CA3AF"/>'
      + '<circle cx="68" cy="88" r="9" fill="#1F2937"/><circle cx="68" cy="88" r="4" fill="#9CA3AF"/>'
      + '<rect x="14" y="58" width="20" height="18" rx="3" fill="#3B82F6" stroke="#1E40AF" stroke-width="1.5"/>'
      + '<path d="M17 66 H31" stroke="#BFDBFE" stroke-width="2"/>'
      + '<path d="M26 84 L34 74 H56 L66 70 L72 84 Z" fill="#1E6BFF" stroke="#1647B8" stroke-width="1.2"/>'
      + '<path d="M60 70 L66 58" stroke="#1F2937" stroke-width="3" stroke-linecap="round"/>'
      + '<path d="M64 58 H71" stroke="#1F2937" stroke-width="3" stroke-linecap="round"/>'
      + '<path d="M40 74 L44 56 Q46 50 52 52 L60 60 L64 59" fill="none" stroke="#1D4ED8" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<path d="M44 74 L52 76 L56 84" fill="none" stroke="#1E3A8A" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<circle cx="49" cy="44" r="8" fill="#1D4ED8"/>'
      + '<path d="M50 41 H57 Q58 46 54 47 H50 Z" fill="#93C5FD"/>';
    return left ? '<g transform="translate(92 0) scale(-1 1)">'+g+'</g>' : g;
  }
  function bikeIcon(deg){ return marker(riderArt(deg > 180 && deg < 360), LBL.driver); }
  function pinIcon(kind){ return marker(kind==='store' ? storeArt() : houseArt(), kind==='store' ? LBL.store : LBL.customer); }

  function drawFallbackLine(){
    if(!driverMarker || !destMarker) return;
    var path=[driverMarker.getPosition(), destMarker.getPosition()];
    if(!fallbackLine){
      fallbackLine = new google.maps.Polyline({ map:map, path:path, geodesic:true, strokeOpacity:0,
        icons:[{ icon:{ path:'M 0,-1 0,1', strokeOpacity:0.9, strokeColor:C.driver, scale:3 }, offset:'0', repeat:'14px' }] });
    } else { fallbackLine.setPath(path); fallbackLine.setMap(map); }
    var m = meters(path[0], path[1]);
    // No road data: rough arrival time at an urban motorbike speed (22 km/h).
    post({type:'eta', duration:fmtDur(m/(22000/3600)), distance:fmtDist(m), durationSec:m/(22000/3600), distanceM:m});
  }
  function clearFallbackLine(){ if(fallbackLine){ fallbackLine.setMap(null); } }
  function fit(force){
    if(!map) return;
    if(userMoved && !force) return;
    if(FOLLOW && driverMarker){ map.panTo(driverMarker.getPosition()); if(force || !fitted){ map.setZoom(17); } fitted = true; return; }
    var b = new google.maps.LatLngBounds(); var n=0;
    [driverMarker, destMarker, extraMarker].forEach(function(m){ if(m){ b.extend(m.getPosition()); n++; } });
    if(n>1){ map.fitBounds(b, 70); google.maps.event.addListenerOnce(map,'idle',function(){ if(map.getZoom()>16) map.setZoom(16); }); }
    else if(n===1){ map.setCenter(b.getCenter()); if(map.getZoom()<14) map.setZoom(15); }
    fitted = true;
  }
  function infoOn(marker, label, open){
    if(!label) return;
    var iw = new google.maps.InfoWindow({content:'<div style="font:600 12px sans-serif;padding:2px 4px">'+esc(label)+'</div>', disableAutoPan:true});
    if(open) iw.open({map:map, anchor:marker});
    marker.addListener('click', function(){ iw.open({map:map, anchor:marker}); });
  }

  // ── road route ──
  function requestRoute(){
    if(!driverMarker || !destMarker || !dirSvc || routing) return;
    routing = true; lastDir = Date.now(); lastDirFrom = ll(driverMarker.getPosition());
    dirSvc.route({origin:driverMarker.getPosition(), destination:destMarker.getPosition(), travelMode:'DRIVING'}, function(res, st){
      routing = false;
      if(st==='OK' && res.routes[0]){
        useFallback = false; clearFallbackLine();
        var leg = res.routes[0].legs[0], pts = [], steps = [];
        (leg.steps||[]).forEach(function(s){
          (s.path||[]).forEach(function(p, i){ if(!(pts.length && i===0)) pts.push(ll(p)); });
          steps.push({ end: pts.length-1, text: stepText(s.instructions), maneuver: s.maneuver||'', distance:(s.distance&&s.distance.text)||'' });
        });
        if(pts.length < 2){ pts = (res.routes[0].overview_path||[]).map(ll); }
        var cum = [0]; for(var i=1;i<pts.length;i++){ cum.push(cum[i-1]+meters(pts[i-1], pts[i])); }
        R = { pts:pts, cum:cum, total: cum[cum.length-1] || leg.distance.value, dist: leg.distance.value, dur: leg.duration.value, steps: steps };
        nearIdx = 0;
        curS = null; // new route: positions are measured along it from now on
        if(!routeLine){ routeLine = new google.maps.Polyline({ map:map, strokeColor:C.driver, strokeWeight:6, strokeOpacity:0.9, zIndex:1 }); }
        post({type:'eta', duration:leg.duration.text, distance:leg.distance.text, steps: steps.map(function(s){ return {text:s.text, distance:s.distance, maneuver:s.maneuver}; }), durationSec: leg.duration.value, distanceM: leg.distance.value});
        post({type:'route', status:'ok'});
        progress(false);
      } else {
        R = null; if(routeLine){ routeLine.setPath([]); }
        useFallback = true; drawFallbackLine();
        post({type:'route', status:'fallback', reason:String(st), km: meters(driverMarker.getPosition(), destMarker.getPosition())/1000});
      }
    });
  }
  // Driver position → nearest route point, trimmed line, remaining distance / time, next manoeuvre.
  function progress(allowReroute){
    if(!R || !driverMarker) return;
    var d = ll(driverMarker.getPosition()), pts = R.pts, best = -1, bestM = 1e12;
    var from = Math.max(0, nearIdx-3), to = Math.min(pts.length-1, nearIdx+120);
    for(var i=from;i<=to;i++){ var m = meters(d, pts[i]); if(m < bestM){ bestM = m; best = i; } }
    if(bestM > 120){ for(var j=0;j<pts.length;j++){ var m2 = meters(d, pts[j]); if(m2 < bestM){ bestM = m2; best = j; } } }
    if(best < 0) return;
    nearIdx = best;
    var off = bestM > 60;
    var nxt = Math.min(pts.length-1, best+1);
    var remain = (nxt > best ? meters(d, pts[nxt]) + (R.cum[pts.length-1]-R.cum[nxt]) : meters(d, pts[best]));
    if(routeLine){ routeLine.setPath([d].concat(pts.slice(nxt))); }
    var ratio = R.total > 0 ? Math.min(1, remain / R.total) : 1;
    var secs = R.dur * ratio;
    post({type:'eta', duration:fmtDur(secs), distance:fmtDist(remain), durationSec:secs, distanceM:remain});
    // Next manoeuvre: the step after the one being driven (its instruction describes the turn).
    var si = 0; while(si < R.steps.length-1 && R.steps[si].end <= best){ si++; }
    var endIdx = R.steps[si].end, toTurn = (endIdx > best ? meters(d, pts[nxt]) + (R.cum[endIdx]-R.cum[nxt]) : 0);
    var nx = R.steps[si+1];
    post({type:'nav', index:si, next: nx ? nx.text : '', maneuver: nx ? nx.maneuver : '', distM: nx ? toTurn : remain, offRoute: off, arriving: !nx});
    // Off the route for real (not GPS noise) → new route at most every 10 s; otherwise refresh every 60 s (traffic).
    var now = Date.now();
    if(allowReroute && ((off && now-lastDir > 10000) || now-lastDir > 60000)){ requestRoute(); }
  }

  function placeDest(pos){
    if(!destMarker){
      destMarker = new google.maps.Marker({position:pos, map:map, icon:pinIcon(DEST_KIND), title:DEST_LABEL || DEST_TITLE, zIndex:2});
      infoOn(destMarker, DEST_LABEL, false); // the bubble already names it; the full name on tap
    } else { destMarker.setPosition(pos); R = null; }
    fit(); requestRoute();
  }
  // ── driver: GPS navigation arrow that slides ALONG THE ROAD and turns smoothly ──
  // Each GPS fix is projected onto the route line; the arrow then travels along the route's own
  // geometry (through every bend) at constant speed, over the time that separated the last two
  // fixes — so it is always moving and never cuts corners. Off the route: straight slide.
  // Look of the reference: blue round badge (halo + white ring), white navigation arrow inside that
  // rotates with the road, and a fixed "Livreur" bubble above it.
  var halo = null, badge = null, tag = null, rot = 0, rotTarget = 0, curS = null, lastFixAt = 0, lastTrim = 0, lastFrame = 0;
  function arrowIcon(r){
    return { path:'M 0,-3 L 2.2,2.4 L 0,1.2 L -2.2,2.4 Z', fillColor:'#FFFFFF', fillOpacity:1, strokeColor:'#FFFFFF', strokeWeight:0.5,
      scale:3.3, rotation:r, anchor:new google.maps.Point(0,0) };
  }
  function haloIcon(){ return { path:google.maps.SymbolPath.CIRCLE, scale:22, fillColor:C.driver, fillOpacity:0.15, strokeColor:C.driver, strokeOpacity:0.3, strokeWeight:1 }; }
  function badgeIcon(){ return { path:google.maps.SymbolPath.CIRCLE, scale:13, fillColor:C.driver, fillOpacity:1, strokeColor:'#FFFFFF', strokeWeight:3 }; }
  function tagIcon(){
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="92" height="34" viewBox="0 0 92 34">' + bubble(LBL.driver) + '</svg>';
    return { url: svgUrl(s), scaledSize: new google.maps.Size(80,30), anchor: new google.maps.Point(40,52) };
  }
  // Metres along the route of a point (projection onto the nearest segment) + its distance to the route.
  function project(p){
    if(!R) return null;
    var pts = R.pts, n = pts.length, best = null;
    function scan(a, b){
      for(var i=a;i<b;i++){
        var A = pts[i], B = pts[i+1], k = Math.cos(A.lat*Math.PI/180)*111320;
        var bx=(B.lng-A.lng)*k, by=(B.lat-A.lat)*110540, px=(p.lng-A.lng)*k, py=(p.lat-A.lat)*110540;
        var L2 = bx*bx+by*by, t = L2 > 0 ? Math.max(0, Math.min(1, (px*bx+py*by)/L2)) : 0;
        var dx = px-bx*t, dy = py-by*t, d = Math.sqrt(dx*dx+dy*dy);
        if(!best || d < best.d){ best = { d:d, i:i, s: R.cum[i] + t*(R.cum[i+1]-R.cum[i]) }; }
      }
    }
    scan(Math.max(0, nearIdx-5), Math.min(n-1, nearIdx+150));
    if(!best || best.d > 80){ scan(0, n-1); }
    return best;
  }
  // Point + direction at a distance along the route.
  function pointAt(s){
    var c = R.cum, pts = R.pts, lo = 0, hi = c.length-1;
    if(s <= 0) return { p: pts[0], h: bearing(pts[0], pts[Math.min(1, pts.length-1)]), i: 0 };
    if(s >= c[hi]) return { p: pts[hi], h: bearing(pts[Math.max(0, hi-1)], pts[hi]), i: hi };
    while(hi - lo > 1){ var mid = (lo+hi) >> 1; if(c[mid] <= s) lo = mid; else hi = mid; }
    var seg = c[lo+1]-c[lo], k = seg > 0 ? (s-c[lo])/seg : 0, A = pts[lo], B = pts[lo+1];
    return { p: { lat: A.lat+(B.lat-A.lat)*k, lng: A.lng+(B.lng-A.lng)*k }, h: bearing(A, B), i: lo };
  }
  function place(p){
    driverMarker.setPosition(p); if(halo) halo.setPosition(p); if(badge) badge.setPosition(p); if(tag) tag.setPosition(p);
    if(FOLLOW && !userMoved){ map.panTo(p); }
  }
  // Smooth turning: the arrow eases towards the road direction instead of snapping.
  function turn(dt){
    var d = ((rotTarget - rot + 540) % 360) - 180;
    if(Math.abs(d) < 0.5) return;
    rot = (rot + d * Math.min(1, dt/220) + 360) % 360;
    driverMarker.setIcon(arrowIcon(rot));
  }
  function trimLine(i, p){
    if(!routeLine || !R) return;
    routeLine.setPath([p].concat(R.pts.slice(i+1)));
  }
  function animate(fromS, toS, fromP, toP, ms){
    if(anim){ cancelAnimationFrame(anim); anim = null; }
    var t0 = performance.now(); lastFrame = t0;
    function step(now){
      var k = ms > 0 ? Math.min(1, (now - t0)/ms) : 1, dt = now - lastFrame; lastFrame = now;
      if(fromS != null){
        var a = pointAt(fromS + (toS - fromS)*k);
        curS = fromS + (toS - fromS)*k; place(a.p);
        if(toS - fromS > 1){ rotTarget = a.h; }
        if(now - lastTrim > 200){ lastTrim = now; nearIdx = a.i; trimLine(a.i, a.p); }
      } else {
        var q = { lat: fromP.lat+(toP.lat-fromP.lat)*k, lng: fromP.lng+(toP.lng-fromP.lng)*k };
        place(q);
      }
      turn(dt);
      if(k < 1){ anim = requestAnimationFrame(step); } else { anim = null; afterMove(); }
    }
    anim = requestAnimationFrame(step);
  }
  function afterMove(){ if(useFallback){ drawFallbackLine(); } progress(true); }
  // The update functions may be injected before Google Maps has loaded: keep the latest value.
  function lmxUpdateDriver(lat, lng, hdg, ms){
    var p = {lat:lat, lng:lng}, now = performance.now();
    if(!map){ DRIVER = p; return; }
    if(!driverMarker){
      rot = rotTarget = hdg >= 0 ? hdg : 0;
      halo = new google.maps.Marker({position:p, map:map, icon:haloIcon(), zIndex:4, clickable:false});
      badge = new google.maps.Marker({position:p, map:map, icon:badgeIcon(), zIndex:5, clickable:false});
      tag = new google.maps.Marker({position:p, map:map, icon:tagIcon(), zIndex:7, clickable:false});
      driverMarker = new google.maps.Marker({position:p, map:map, icon:arrowIcon(rot), title:DRIVER_TITLE, zIndex:6});
      infoOn(driverMarker, DRIVER_TITLE, false);
      lastFixAt = now; fit(); requestRoute(); return;
    }
    // Glide over the real time between two fixes (+8 %) so the arrow keeps moving until the next one.
    var dur = ms === 0 ? 0 : Math.max(800, Math.min(6000, (now - (lastFixAt || now)) * 1.08 || ms || 3000));
    lastFixAt = now;
    if(!fitted){ fit(); }
    var cur = ll(driverMarker.getPosition());
    var pr = (R && !useFallback) ? project(p) : null;
    if(pr && pr.d < 45){
      var startS = curS != null ? curS : (project(cur) || pr).s;
      var toS = pr.s;
      if(toS < startS - 30){ startS = toS; }            // big step back (U-turn / new route): restart from there
      else if(toS < startS){ toS = startS; }             // GPS jitter backwards: hold position
      animate(startS, toS, null, null, dur);
    } else {
      curS = null;
      if(meters(cur, p) > 4){ rotTarget = bearing(cur, p); } else if(hdg >= 0){ rotTarget = hdg; }
      animate(null, null, cur, p, meters(cur, p) > 3000 ? 0 : dur);
    }
  }
  function lmxUpdateDest(lat,lng){ if(!map){ DEST_LL = {lat:lat,lng:lng}; return; } placeDest({lat:lat,lng:lng}); }
  function lmxUpdateExtra(lat,lng){
    var p = {lat:lat,lng:lng};
    if(!map){ EXTRA_LL = p; return; }
    if(!extraMarker){
      extraMarker = new google.maps.Marker({position:p, map:map, icon:pinIcon(EXTRA_KIND), title:EXTRA_LABEL, zIndex:1});
      infoOn(extraMarker, EXTRA_LABEL, false);
    } else { extraMarker.setPosition(p); }
    if(!fitted){ fit(); }
  }
  window.lmxRecenter = function(){ userMoved = false; fit(true); };
  window.lmxUpdateDriver = lmxUpdateDriver;
  window.lmxUpdateDest = lmxUpdateDest;
  window.lmxUpdateExtra = lmxUpdateExtra;

  function initMap(){
    var center = DRIVER || DEST_LL || EXTRA_LL || CONAKRY;
    map = new google.maps.Map(document.getElementById('map'), {
      center: center, zoom: 14, disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy',
    });
    map.addListener('dragstart', function(){ userMoved = true; });
    dirSvc = new google.maps.DirectionsService();
    if(EXTRA_LL){ lmxUpdateExtra(EXTRA_LL.lat, EXTRA_LL.lng); }
    if(DRIVER){ lmxUpdateDriver(DRIVER.lat, DRIVER.lng, -1, 0); }
    if(DEST_LL){ placeDest(DEST_LL); }
    else if(DEST_ADDR){ new google.maps.Geocoder().geocode({address:DEST_ADDR}, function(r,s){ if(s==='OK' && r[0]){ placeDest(r[0].geometry.location); } else { post({type:'route', status:'nodest'}); } }); }
  }
  window.initMap = initMap;
</script>
<script async src="https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&language=${encodeURIComponent(o.lang)}&region=GN&callback=initMap" onerror="post({type:'maperror', reason:'load'})"></script>
</body></html>`;
}
