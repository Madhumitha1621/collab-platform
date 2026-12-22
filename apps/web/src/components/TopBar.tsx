import { LogOut, Monitor, Moon, Sun } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { useTheme, type Theme } from '../theme';
import { Avatar, colorFor } from './Avatar';
import { SearchBox } from './SearchBox';

const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
const ICONS = { system: Monitor, light: Sun, dark: Moon };

function ThemeButton() {
  const [theme, setTheme] = useTheme();
  const Icon = ICONS[theme];
  const label = `Theme: ${theme}. Switch to ${NEXT[theme]}`;
  return (
    <button type="button" className="icon-button" aria-label={label} title={label} onClick={() => setTheme(NEXT[theme])}>
      <Icon size={18} aria-hidden />
    </button>
  );
}

export function TopBar() {
  const { user, logout } = useAuth();
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <img src="/favicon.svg" alt="" width={26} height={26} />
        Collab
      </Link>
      {user && <SearchBox />}
      <div className="topbar-actions">
        <ThemeButton />
        {user && (
          <>
            <span className="topbar-user">
              <Avatar name={user.name} color={colorFor(user.id)} />
              <span className="topbar-name">{user.name}</span>
            </span>
            <button type="button" className="icon-button" aria-label="Log out" title="Log out" onClick={() => void logout()}>
              <LogOut size={18} aria-hidden />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
