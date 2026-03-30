import React from 'react';
import { Home, Film, Settings } from 'lucide-react';

const MobileNav = () => {
  return (
    <div style={{
      position: 'fixed',
      bottom: 0,
      left: 0,
      right: 0,
      height: '60px',
      backgroundColor: 'var(--bg-primary)',
      borderTop: '1px solid var(--border-primary)',
      display: 'flex',
      justifyContent: 'space-around',
      alignItems: 'center',
      zIndex: 1000,
    }}>
      <button style={{ color: 'var(--text-primary)', background: 'none', border: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
        <Home size={24} />
        <span style={{ fontSize: '10px' }}>Dashboard</span>
      </button>
      <button style={{ color: 'var(--text-secondary)', background: 'none', border: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
        <Film size={24} />
        <span style={{ fontSize: '10px' }}>Workspace</span>
      </button>
      <button style={{ color: 'var(--text-secondary)', background: 'none', border: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
        <Settings size={24} />
        <span style={{ fontSize: '10px' }}>Settings</span>
      </button>
    </div>
  );
};

export default MobileNav;
