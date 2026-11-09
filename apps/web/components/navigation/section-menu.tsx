import type { ReactNode } from 'react';
import styles from './section-menu.module.css';

// Keep the same authorized links; native details provides a keyboard-accessible mobile menu.
export default function SectionMenu({children}:{children:ReactNode}) {
  return <div className={styles.container}>
    <div className={styles.desktop}>{children}</div>
    <details className={styles.mobile}>
      <summary>Menu HepiPro <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="m6 9 6 6 6-6"/></svg></summary>
      {children}
    </details>
  </div>;
}
