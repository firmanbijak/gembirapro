'use client';
import {useId,useRef,useState,type ReactNode} from 'react';
import styles from './collapsible-sidebar.module.css';
import LogoutButton from './logout-button';

export default function CollapsibleSidebar({enabled,children,className,label='Superadmin'}:{enabled:boolean;children:ReactNode;className:string;label?:string}){
 const [expanded,setExpanded]=useState(false);
 const toggle=useRef<HTMLButtonElement>(null),id=useId();
 const logout=label==='Superadmin'?<LogoutButton label="Log Out"/>:null;
 if(!enabled)return <aside className={className}>{children}{logout}</aside>;
 return <aside className={`${className} ${styles.sidebar} ${expanded?styles.expanded:''}`}
  onPointerEnter={event=>{if(event.pointerType==='mouse')setExpanded(true);}}
  onPointerLeave={event=>{if(!event.currentTarget.querySelector(':focus-visible'))setExpanded(false);}}
  onFocusCapture={event=>{if(event.target!==toggle.current)setExpanded(true);}}
  onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget))setExpanded(false);}}
  onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();setExpanded(false);toggle.current?.focus();}}}>
  <button ref={toggle} type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={id} aria-label={`${expanded?'Tutup':'Buka'} menu ${label}`} onClick={()=>setExpanded(value=>!value)}>
   <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={expanded?'m14 6-6 6 6 6':'M4 6h16M4 12h16M4 18h16'}/></svg>
  </button>
  <div id={id} className={styles.contents}>{children}{logout}</div>
 </aside>;
}
