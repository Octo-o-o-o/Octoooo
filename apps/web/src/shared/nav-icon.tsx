import type {ReactNode} from 'react';

const drawings:Record<string,ReactNode>={
 now:<><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></>,
 artifacts:<><path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/></>,
 workspace:<><path d="M7 3h8l4 4v14H5V3h2Zm8 0v5h4M9 12h6M9 16h6"/></>,
 human:<><path d="M4 4h16v12H9l-5 4V4Z"/><circle cx="9" cy="10" r=".6"/><circle cx="15" cy="10" r=".6"/></>,
 cases:<><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3M3 12c6 3 12 3 18 0M12 12v4"/></>,
 personal:<><path d="M4 4h16v17H4V4ZM4 9h16M9 14h6"/></>,
 more:<><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></>,
 backup:<><path d="M4 10a8 8 0 1 1 1 8M4 4v6h6M12 8v5l3 2"/></>,
 attention:<><path d="M5 16h14l-2-3V9a5 5 0 0 0-10 0v4l-2 3ZM10 20h4"/></>,
 onboarding:<><circle cx="12" cy="12" r="8"/><path d="m15 8-2 6-4 2 2-6 4-2Z"/></>,
 connections:<><path d="m9 15-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 2 2-2a4 4 0 1 1 6 6l-4 4a4 4 0 0 1-6 0m-3-1 8-8" transform="translate(1 0) scale(.92)"/></>,
 device:<><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></>,
 devices:<><rect x="3" y="3" width="12" height="15" rx="2"/><rect x="13" y="8" width="8" height="13" rx="1.5"/></>,
 management:<><path d="m12 3 8 3v6c0 5-8 9-8 9S4 17 4 12V6l8-3Zm-4 9 3 3 5-6"/></>,
 history:<><path d="M4 10a8 8 0 1 1 1 8M4 4v6h6M12 8v5l3 2"/></>,
 replies:<><path d="M4 7h16v13H4V7Zm0 7h5l1 2h4l1-2h5M8 3h8"/></>,
 context:<><path d="M8 4h12v16H4V8l4-4Zm0 0v5H4M9 13h6M9 17h4"/></>,
 consumption:<><path d="M4 20h17M7 16V9m6 7V4m6 12v-5"/></>,
 speech:<><path d="M4 10v4m4-8v12m4-15v18m4-15v12m4-8v4"/></>,
 studio:<><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>,
 feishu:<><path d="m3 4 18 8-18 8 4-8-4-8Zm4 8h14"/></>,
 settings:<><circle cx="12" cy="12" r="3"/><path d="M10 3h4l1 3 3 1 3 3v4l-3 3-3 1-1 3h-4l-1-3-3-1-3-3v-4l3-3 3-1 1-3Z"/></>,
 refresh:<><path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6"/></>,
 lock:<><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
 chevron:<path d="m9 5 7 7-7 7"/>,
};
const aliases:Record<string,string>={'human-settings':'studio',mcp:'connections',usage:'consumption',source:'workspace'};
export function NavIcon({name,className=''}:{name:string;className?:string}){return <svg className={`nav-icon ${className}`} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{drawings[aliases[name]??name]??drawings.more}</svg>;}
