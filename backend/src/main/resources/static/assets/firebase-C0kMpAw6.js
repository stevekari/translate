import{r as b,_ as T,C as A,b as E,E as W,o as ve,F as Y,L as Se,g as D,e as J,f as X,v as Z,h as L,j as Q,d as Ee,k as ke,s as Re,R as Ce,l as Pe,m as _e,n as Fe,q as De,t as Ne,G as Oe,u as Me,w as $e,x as xe}from"./vendor-firebase-CZOs94Mp.js";const ee="@firebase/installations",N="0.6.24";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const te=1e4,ne=`w:${N}`,ae="FIS_v2",qe="https://firebaseinstallations.googleapis.com/v1",Le=60*60*1e3,Ue="installations",je="Installations";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Ve={"missing-app-config-values":'Missing App configuration value: "{$valueName}"',"not-registered":"Firebase Installation is not registered.","installation-not-found":"Firebase Installation not found.","request-failed":'{$requestName} request failed with error "{$serverCode} {$serverStatus}: {$serverMessage}"',"app-offline":"Could not process request. Application offline.","delete-pending-registration":"Can't delete installation while there is a pending registration request."},w=new W(Ue,je,Ve);function ie(e){return e instanceof Y&&e.code.includes("request-failed")}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function re({projectId:e}){return`${qe}/projects/${e}/installations`}function se(e){return{token:e.token,requestStatus:2,expiresIn:Be(e.expiresIn),creationTime:Date.now()}}async function oe(e,t){const a=(await t.json()).error;return w.create("request-failed",{requestName:e,serverCode:a.code,serverMessage:a.message,serverStatus:a.status})}function ce({apiKey:e}){return new Headers({"Content-Type":"application/json",Accept:"application/json","x-goog-api-key":e})}function ze(e,{refreshToken:t}){const n=ce(e);return n.append("Authorization",Ge(t)),n}async function le(e){const t=await e();return t.status>=500&&t.status<600?e():t}function Be(e){return Number(e.replace("s","000"))}function Ge(e){return`${ae} ${e}`}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Ke({appConfig:e,heartbeatServiceProvider:t},{fid:n}){const a=re(e),i=ce(e),r=t.getImmediate({optional:!0});if(r){const l=await r.getHeartbeatsHeader();l&&i.append("x-firebase-client",l)}const s={fid:n,authVersion:ae,appId:e.appId,sdkVersion:ne},o={method:"POST",headers:i,body:JSON.stringify(s)},c=await le(()=>fetch(a,o));if(c.ok){const l=await c.json();return{fid:l.fid||n,registrationStatus:2,refreshToken:l.refreshToken,authToken:se(l.authToken)}}else throw await oe("Create Installation",c)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ue(e){return new Promise(t=>{setTimeout(t,e)})}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function He(e){return btoa(String.fromCharCode(...e)).replace(/\+/g,"-").replace(/\//g,"_")}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const We=/^[cdef][\w-]{21}$/,F="";function Ye(){try{const e=new Uint8Array(17);(self.crypto||self.msCrypto).getRandomValues(e),e[0]=112+e[0]%16;const n=Je(e);return We.test(n)?n:F}catch{return F}}function Je(e){return He(e).substr(0,22)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function k(e){return`${e.appName}!${e.appId}`}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const de=new Map;function fe(e,t){const n=k(e);pe(n,t),Xe(n,t)}function pe(e,t){const n=de.get(e);if(n)for(const a of n)a(t)}function Xe(e,t){const n=Ze();n&&n.postMessage({key:e,fid:t}),Qe()}let m=null;function Ze(){return!m&&"BroadcastChannel"in self&&(m=new BroadcastChannel("[Firebase] FID Change"),m.onmessage=e=>{pe(e.data.key,e.data.fid)}),m}function Qe(){de.size===0&&m&&(m.close(),m=null)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const et="firebase-installations-database",tt=1,y="firebase-installations-store";let C=null;function O(){return C||(C=ve(et,tt,{upgrade:(e,t)=>{switch(t){case 0:e.createObjectStore(y)}}})),C}async function v(e,t){const n=k(e),i=(await O()).transaction(y,"readwrite"),r=i.objectStore(y),s=await r.get(n);return await r.put(t,n),await i.done,(!s||s.fid!==t.fid)&&fe(e,t.fid),t}async function he(e){const t=k(e),a=(await O()).transaction(y,"readwrite");await a.objectStore(y).delete(t),await a.done}async function R(e,t){const n=k(e),i=(await O()).transaction(y,"readwrite"),r=i.objectStore(y),s=await r.get(n),o=t(s);return o===void 0?await r.delete(n):await r.put(o,n),await i.done,o&&(!s||s.fid!==o.fid)&&fe(e,o.fid),o}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function M(e){let t;const n=await R(e.appConfig,a=>{const i=nt(a),r=at(e,i);return t=r.registrationPromise,r.installationEntry});return n.fid===F?{installationEntry:await t}:{installationEntry:n,registrationPromise:t}}function nt(e){const t=e||{fid:Ye(),registrationStatus:0};return ge(t)}function at(e,t){if(t.registrationStatus===0){if(!navigator.onLine){const i=Promise.reject(w.create("app-offline"));return{installationEntry:t,registrationPromise:i}}const n={fid:t.fid,registrationStatus:1,registrationTime:Date.now()},a=it(e,n);return{installationEntry:n,registrationPromise:a}}else return t.registrationStatus===1?{installationEntry:t,registrationPromise:rt(e)}:{installationEntry:t}}async function it(e,t){try{const n=await Ke(e,t);return v(e.appConfig,n)}catch(n){throw ie(n)&&n.customData.serverCode===409?await he(e.appConfig):await v(e.appConfig,{fid:t.fid,registrationStatus:0}),n}}async function rt(e){let t=await U(e.appConfig);for(;t.registrationStatus===1;)await ue(100),t=await U(e.appConfig);if(t.registrationStatus===0){const{installationEntry:n,registrationPromise:a}=await M(e);return a||n}return t}function U(e){return R(e,t=>{if(!t)throw w.create("installation-not-found");return ge(t)})}function ge(e){return st(e)?{fid:e.fid,registrationStatus:0}:e}function st(e){return e.registrationStatus===1&&e.registrationTime+te<Date.now()}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function ot({appConfig:e,heartbeatServiceProvider:t},n){const a=ct(e,n),i=ze(e,n),r=t.getImmediate({optional:!0});if(r){const l=await r.getHeartbeatsHeader();l&&i.append("x-firebase-client",l)}const s={installation:{sdkVersion:ne,appId:e.appId}},o={method:"POST",headers:i,body:JSON.stringify(s)},c=await le(()=>fetch(a,o));if(c.ok){const l=await c.json();return se(l)}else throw await oe("Generate Auth Token",c)}function ct(e,{fid:t}){return`${re(e)}/${t}/authTokens:generate`}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function $(e,t=!1){let n;const a=await R(e.appConfig,r=>{if(!me(r))throw w.create("not-registered");const s=r.authToken;if(!t&&dt(s))return r;if(s.requestStatus===1)return n=lt(e,t),r;{if(!navigator.onLine)throw w.create("app-offline");const o=pt(r);return n=ut(e,o),o}});return n?await n:a.authToken}async function lt(e,t){let n=await j(e.appConfig);for(;n.authToken.requestStatus===1;)await ue(100),n=await j(e.appConfig);const a=n.authToken;return a.requestStatus===0?$(e,t):a}function j(e){return R(e,t=>{if(!me(t))throw w.create("not-registered");const n=t.authToken;return ht(n)?{...t,authToken:{requestStatus:0}}:t})}async function ut(e,t){try{const n=await ot(e,t),a={...t,authToken:n};return await v(e.appConfig,a),n}catch(n){if(ie(n)&&(n.customData.serverCode===401||n.customData.serverCode===404))await he(e.appConfig);else{const a={...t,authToken:{requestStatus:0}};await v(e.appConfig,a)}throw n}}function me(e){return e!==void 0&&e.registrationStatus===2}function dt(e){return e.requestStatus===2&&!ft(e)}function ft(e){const t=Date.now();return t<e.creationTime||e.creationTime+e.expiresIn<t+Le}function pt(e){const t={requestStatus:1,requestTime:Date.now()};return{...e,authToken:t}}function ht(e){return e.requestStatus===1&&e.requestTime+te<Date.now()}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function gt(e){const t=e,{installationEntry:n,registrationPromise:a}=await M(t);return a?a.catch(console.error):$(t).catch(console.error),n.fid}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function mt(e,t=!1){const n=e;return await wt(n),(await $(n,t)).token}async function wt(e){const{registrationPromise:t}=await M(e);t&&await t}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function yt(e){if(!e||!e.options)throw P("App Configuration");if(!e.name)throw P("App Name");const t=["projectId","apiKey","appId"];for(const n of t)if(!e.options[n])throw P(n);return{appName:e.name,projectId:e.options.projectId,apiKey:e.options.apiKey,appId:e.options.appId}}function P(e){return w.create("missing-app-config-values",{valueName:e})}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const we="installations",It="installations-internal",bt=e=>{const t=e.getProvider("app").getImmediate(),n=yt(t),a=E(t,"heartbeat");return{app:t,appConfig:n,heartbeatServiceProvider:a,_delete:()=>Promise.resolve()}},Tt=e=>{const t=e.getProvider("app").getImmediate(),n=E(t,we).getImmediate();return{getId:()=>gt(n),getToken:i=>mt(n,i)}};function At(){T(new A(we,bt,"PUBLIC")),T(new A(It,Tt,"PRIVATE"))}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */At();b(ee,N);b(ee,N,"esm2020");/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const S="analytics",vt="firebase_id",St="origin",Et=60*1e3,kt="https://firebase.googleapis.com/v1alpha/projects/-/apps/{app-id}/webConfig",x="https://www.googletagmanager.com/gtag/js";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const u=new Se("@firebase/analytics");/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Rt={"already-exists":"A Firebase Analytics instance with the appId {$id}  already exists. Only one Firebase Analytics instance can be created for each appId.","already-initialized":"initializeAnalytics() cannot be called again with different options than those it was initially called with. It can be called again with the same options to return the existing instance, or getAnalytics() can be used to get a reference to the already-initialized instance.","already-initialized-settings":"Firebase Analytics has already been initialized.settings() must be called before initializing any Analytics instanceor it will have no effect.","interop-component-reg-failed":"Firebase Analytics Interop Component failed to instantiate: {$reason}","invalid-analytics-context":"Firebase Analytics is not supported in this environment. Wrap initialization of analytics in analytics.isSupported() to prevent initialization in unsupported environments. Details: {$errorInfo}","indexeddb-unavailable":"IndexedDB unavailable or restricted in this environment. Wrap initialization of analytics in analytics.isSupported() to prevent initialization in unsupported environments. Details: {$errorInfo}","fetch-throttle":"The config fetch request timed out while in an exponential backoff state. Unix timestamp in milliseconds when fetch request throttling ends: {$throttleEndTimeMillis}.","config-fetch-failed":"Dynamic config fetch failed: [{$httpStatus}] {$responseMessage}","no-api-key":'The "apiKey" field is empty in the local Firebase config. Firebase Analytics requires this field tocontain a valid API key.',"no-app-id":'The "appId" field is empty in the local Firebase config. Firebase Analytics requires this field tocontain a valid app ID.',"no-client-id":'The "client_id" field is empty.',"invalid-gtag-resource":"Trusted Types detected an invalid gtag resource: {$gtagURL}."},d=new W("analytics","Analytics",Rt);/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ct(e){if(!e.startsWith(x)){const t=d.create("invalid-gtag-resource",{gtagURL:e});return u.warn(t.message),""}return e}function ye(e){return Promise.all(e.map(t=>t.catch(n=>n)))}function Pt(e,t){let n;return window.trustedTypes&&(n=window.trustedTypes.createPolicy(e,t)),n}function _t(e,t){const n=Pt("firebase-js-sdk-policy",{createScriptURL:Ct}),a=document.createElement("script"),i=`${x}?l=${e}&id=${t}`;a.src=n?n==null?void 0:n.createScriptURL(i):i,a.async=!0,document.head.appendChild(a)}function Ft(e){let t=[];return Array.isArray(window[e])?t=window[e]:window[e]=t,t}async function Dt(e,t,n,a,i,r){const s=a[i];try{if(s)await t[s];else{const c=(await ye(n)).find(l=>l.measurementId===i);c&&await t[c.appId]}}catch(o){u.error(o)}e("config",i,r)}async function Nt(e,t,n,a,i){try{let r=[];if(i&&i.send_to){let s=i.send_to;Array.isArray(s)||(s=[s]);const o=await ye(n);for(const c of s){const l=o.find(p=>p.measurementId===c),f=l&&t[l.appId];if(f)r.push(f);else{r=[];break}}}r.length===0&&(r=Object.values(t)),await Promise.all(r),e("event",a,i||{})}catch(r){u.error(r)}}function Ot(e,t,n,a){async function i(r,...s){try{if(r==="event"){const[o,c]=s;await Nt(e,t,n,o,c)}else if(r==="config"){const[o,c]=s;await Dt(e,t,n,a,o,c)}else if(r==="consent"){const[o,c]=s;e("consent",o,c)}else if(r==="get"){const[o,c,l]=s;e("get",o,c,l)}else if(r==="set"){const[o]=s;e("set",o)}else e(r,...s)}catch(o){u.error(o)}}return i}function Mt(e,t,n,a,i){let r=function(...s){window[a].push(arguments)};return window[i]&&typeof window[i]=="function"&&(r=window[i]),window[i]=Ot(r,e,t,n),{gtagCore:r,wrappedGtag:window[i]}}function $t(e){const t=window.document.getElementsByTagName("script");for(const n of Object.values(t))if(n.src&&n.src.includes(x)&&n.src.includes(e))return n;return null}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const xt=30,qt=1e3;class Lt{constructor(t={},n=qt){this.throttleMetadata=t,this.intervalMillis=n}getThrottleMetadata(t){return this.throttleMetadata[t]}setThrottleMetadata(t,n){this.throttleMetadata[t]=n}deleteThrottleMetadata(t){delete this.throttleMetadata[t]}}const Ie=new Lt;function Ut(e){return new Headers({Accept:"application/json","x-goog-api-key":e})}async function jt(e){var s;const{appId:t,apiKey:n}=e,a={method:"GET",headers:Ut(n)},i=kt.replace("{app-id}",t),r=await fetch(i,a);if(r.status!==200&&r.status!==304){let o="";try{const c=await r.json();(s=c.error)!=null&&s.message&&(o=c.error.message)}catch{}throw d.create("config-fetch-failed",{httpStatus:r.status,responseMessage:o})}return r.json()}async function Vt(e,t=Ie,n){const{appId:a,apiKey:i,measurementId:r}=e.options;if(!a)throw d.create("no-app-id");if(!i){if(r)return{measurementId:r,appId:a};throw d.create("no-api-key")}const s=t.getThrottleMetadata(a)||{backoffCount:0,throttleEndTimeMillis:Date.now()},o=new Gt;return setTimeout(async()=>{o.abort()},Et),be({appId:a,apiKey:i,measurementId:r},s,o,t)}async function be(e,{throttleEndTimeMillis:t,backoffCount:n},a,i=Ie){var o;const{appId:r,measurementId:s}=e;try{await zt(a,t)}catch(c){if(s)return u.warn(`Timed out fetching this Firebase app's measurement ID from the server. Falling back to the measurement ID ${s} provided in the "measurementId" field in the local Firebase config. [${c==null?void 0:c.message}]`),{appId:r,measurementId:s};throw c}try{const c=await jt(e);return i.deleteThrottleMetadata(r),c}catch(c){const l=c;if(!Bt(l)){if(i.deleteThrottleMetadata(r),s)return u.warn(`Failed to fetch this Firebase app's measurement ID from the server. Falling back to the measurement ID ${s} provided in the "measurementId" field in the local Firebase config. [${l==null?void 0:l.message}]`),{appId:r,measurementId:s};throw c}const f=Number((o=l==null?void 0:l.customData)==null?void 0:o.httpStatus)===503?L(n,i.intervalMillis,xt):L(n,i.intervalMillis),p={throttleEndTimeMillis:Date.now()+f,backoffCount:n+1};return i.setThrottleMetadata(r,p),u.debug(`Calling attemptFetch again in ${f} millis`),be(e,p,a,i)}}function zt(e,t){return new Promise((n,a)=>{const i=Math.max(t-Date.now(),0),r=setTimeout(n,i);e.addEventListener(()=>{clearTimeout(r),a(d.create("fetch-throttle",{throttleEndTimeMillis:t}))})})}function Bt(e){if(!(e instanceof Y)||!e.customData)return!1;const t=Number(e.customData.httpStatus);return t===429||t===500||t===503||t===504}class Gt{constructor(){this.listeners=[]}addEventListener(t){this.listeners.push(t)}abort(){this.listeners.forEach(t=>t())}}async function Kt(e,t,n,a,i){if(i&&i.global){e("event",n,a);return}else{const r=await t,s={...a,send_to:r};e("event",n,s)}}async function Ht(e,t,n,a){if(a&&a.global){const i={};for(const r of Object.keys(n))i[`user_properties.${r}`]=n[r];return e("set",i),Promise.resolve()}else{const i=await t;e("config",i,{update:!0,user_properties:n})}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Wt(){if(X())try{await Z()}catch(e){return u.warn(d.create("indexeddb-unavailable",{errorInfo:e==null?void 0:e.toString()}).message),!1}else return u.warn(d.create("indexeddb-unavailable",{errorInfo:"IndexedDB is not available in this environment."}).message),!1;return!0}async function Yt(e,t,n,a,i,r,s){const o=Vt(e);o.then(h=>{n[h.measurementId]=h.appId,e.options.measurementId&&h.measurementId!==e.options.measurementId&&u.warn(`The measurement ID in the local Firebase config (${e.options.measurementId}) does not match the measurement ID fetched from the server (${h.measurementId}). To ensure analytics events are always sent to the correct Analytics property, update the measurement ID field in the local config or remove it from the local config.`)}).catch(h=>u.error(h)),t.push(o);const c=Wt().then(h=>{if(h)return a.getId()}),[l,f]=await Promise.all([o,c]);$t(r)||_t(r,l.measurementId),i("js",new Date);const p=(s==null?void 0:s.config)??{};return p[St]="firebase",p.update=!0,f!=null&&(p[vt]=f),i("config",l.measurementId,p),l.measurementId}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Jt{constructor(t){this.app=t}_delete(){return delete I[this.app.options.appId],Promise.resolve()}}let I={},V=[];const z={};let _="dataLayer",Xt="gtag",B,q,G=!1;function Zt(){const e=[];if(J()&&e.push("This is a browser extension environment."),Q()||e.push("Cookies are not available."),e.length>0){const t=e.map((a,i)=>`(${i+1}) ${a}`).join(" "),n=d.create("invalid-analytics-context",{errorInfo:t});u.warn(n.message)}}function Qt(e,t,n){Zt();const a=e.options.appId;if(!a)throw d.create("no-app-id");if(!e.options.apiKey)if(e.options.measurementId)u.warn(`The "apiKey" field is empty in the local Firebase config. This is needed to fetch the latest measurement ID for this Firebase app. Falling back to the measurement ID ${e.options.measurementId} provided in the "measurementId" field in the local Firebase config.`);else throw d.create("no-api-key");if(I[a]!=null)throw d.create("already-exists",{id:a});if(!G){Ft(_);const{wrappedGtag:r,gtagCore:s}=Mt(I,V,z,_,Xt);q=r,B=s,G=!0}return I[a]=Yt(e,V,z,t,B,_,n),new Jt(e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function en(e=Ee()){e=D(e);const t=E(e,S);return t.isInitialized()?t.getImmediate():tn(e)}function tn(e,t={}){const n=E(e,S);if(n.isInitialized()){const i=n.getImmediate();if(ke(t,n.getOptions()))return i;throw d.create("already-initialized")}return n.initialize({options:t})}async function nn(){if(J()||!Q()||!X())return!1;try{return await Z()}catch{return!1}}function an(e,t,n){e=D(e),Ht(q,I[e.app.options.appId],t,n).catch(a=>u.error(a))}function rn(e,t,n,a){e=D(e),Kt(q,I[e.app.options.appId],t,n,a).catch(i=>u.error(i))}const K="@firebase/analytics",H="0.10.25";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function sn(){T(new A(S,(t,{options:n})=>{const a=t.getProvider("app").getImmediate(),i=t.getProvider("installations-internal").getImmediate();return Qt(a,i,n)},"PUBLIC")),T(new A("analytics-internal",e,"PRIVATE")),b(K,H),b(K,H,"esm2020");function e(t){try{const n=t.getProvider(S).getImmediate();return{logEvent:(a,i,r)=>rn(n,a,i,r),setUserProperties:(a,i)=>an(n,a,i)}}catch(n){throw d.create("interop-component-reg-failed",{reason:n})}}}sn();const on={apiKey:"AIzaSyDOH0x6KxtJxjKqG7_GpbhliKFfHzs9JSY",authDomain:"giochat-7ff08.firebaseapp.com",projectId:"giochat-7ff08",storageBucket:"giochat-7ff08.firebasestorage.app",messagingSenderId:"384987121915",appId:"1:384987121915:web:02e89d0bb9858c4301c85e",measurementId:"G-9HNCC0YZFX"},Te=xe(on);nn().then(e=>e?en(Te):null).catch(e=>(console.warn("Firebase Analytics is unavailable:",e),null));const g=$e(Te),Ae=new Oe;Ae.setCustomParameters({prompt:"select_account"});async function ln(){try{const t=(await Ne(g,Ae)).user;return{idToken:await t.getIdToken(),email:t.email,displayName:t.displayName,photoUrl:t.photoURL,firebaseUid:t.uid}}catch(e){throw e.code==="auth/popup-closed-by-user"?new Error("Sign-in popup was closed before completing."):e.code==="auth/cancelled-popup-request"?new Error("Sign-in cancelled."):e.code==="auth/unauthorized-domain"?new Error("This domain is not authorized in Firebase Console (Authentication > Settings > Authorized domains)."):e}}async function un(e,t){if(!e||!t)return null;try{return(await Me(g,e.trim(),t)).user}catch(n){if((n==null?void 0:n.code)==="auth/email-already-in-use")return null;throw n}}async function dn(e,t){const n=await Re(g,e.trim(),t);return{idToken:await n.user.getIdToken(),email:n.user.email,displayName:n.user.displayName,photoUrl:n.user.photoURL}}async function fn(e){const t=(e||"").trim();if(!t)throw new Error("Enter your email address.");const n=typeof window<"u"?`${window.location.origin}/login`:void 0;try{await _e(g,t,n?{url:n,handleCodeInApp:!1}:void 0)}catch(a){throw(a==null?void 0:a.code)==="auth/user-not-found"?new Error("No Firebase account found for that email. Try Google Sign-In or check the email spelling."):(a==null?void 0:a.code)==="auth/invalid-email"?new Error("Enter a valid email address."):(a==null?void 0:a.code)==="auth/too-many-requests"?new Error("Too many reset requests. Please wait a few minutes and try again."):a}}async function pn(e,t){const n=await Fe(g,e.trim());return await De(g,e.trim(),t),{email:n}}async function hn(e,t){const n=(e||"").trim().replace(/[\s\-()]/g,"");if(!/^\+[0-9]{7,18}$/.test(n))throw new Error("Enter your phone number with country code (for example: +233... or +1...).");if(typeof window<"u"){if(window.__gioRecaptchaVerifier){try{window.__gioRecaptchaVerifier.clear()}catch{}window.__gioRecaptchaVerifier=null}window.__gioRecaptchaVerifier=new Ce(g,t,{size:"invisible"})}return await Pe(g,n,window.__gioRecaptchaVerifier)}async function gn(e,t){const n=(t||"").trim();if(!/^\d{6}$/.test(n))throw new Error("Enter the 6-digit SMS code sent to your phone.");const a=await e.confirm(n);return{idToken:await a.user.getIdToken(),phoneNumber:a.user.phoneNumber}}export{hn as a,fn as b,pn as c,ln as d,Te as e,un as r,dn as s,gn as v};
