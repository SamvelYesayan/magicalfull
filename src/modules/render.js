import { services, principles, processSteps } from './content.js';

// Renders the card sections of the home page from content.js (Armenian comes from translations.js).
const I=n=>`<svg class="i" aria-hidden="true"><use href="#${n}"/></svg>`;
const H=(id,a)=>document.getElementById(id).innerHTML=a;
const n2=i=>String(i+1).padStart(2,'0');
H('svc',services.map((s,i)=>`<div class="svc-i rv" style="--d:${i%3*70}ms">${I(s[0])}<h3>${s[1]}</h3><p>${s[2]}</p></div>`).join(''));
H('whyg',principles.map((s,i)=>`<div class="prin-i rv" style="--d:${i*70}ms"><em>${n2(i)}</em><h3>${s[1]}</h3><p>${s[2]}</p></div>`).join(''));
H('steps',processSteps.map((s,i)=>`<div class="st rv" style="--d:${i*70}ms"><div class="c">${I(s[0])}<em>${n2(i)}</em></div><div><h3>${s[1]}</h3><p>${s[2]}</p></div></div>`).join(''));
