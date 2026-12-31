import React, { useEffect, useRef, useState } from 'react';
import { Globe, Heart, LayoutGrid, Search, ShoppingCart, UserRound, X } from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import './store.css';
import { useStore } from '../state.jsx';
import { Art, Price, matches } from './Product.jsx';

export { GameCard, Price, Detail } from './Product.jsx';
export { Home } from './Home.jsx';
export { Browse } from './Browse.jsx';

export function Logo() {
  return (
    <Link className="risen-logo" to="/" aria-label="Risen Gaming">
      <span aria-hidden="true" />
      RISEN
    </Link>
  );
}

function HeaderSearch() {
  const { products, t } = useStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    setOpen(false);
    setQuery(location.pathname === '/search' ? params.get('q') || '' : '');
  }, [location, params]);

  useEffect(() => {
    const onShortcut = (event) => {
      if (
        event.key !== '/' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.target.isContentEditable ||
        event.target.matches('input, textarea, select')
      )
        return;
      event.preventDefault();
      input.current.focus();
      input.current.select();
    };
    document.addEventListener('keydown', onShortcut);
    return () => document.removeEventListener('keydown', onShortcut);
  }, []);

  const search = query.trim();
  const show = open && search.length > 0;
  const found = show ? products.filter((p) => matches(p, search, t)).slice(0, 4) : [];
  const go = search ? '/search?q=' + encodeURIComponent(search) : '/search';

  return (
    <form
      className="nav-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        setOpen(false);
        input.current.blur();
        navigate(go);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          input.current.focus();
          setOpen(false);
        }
      }}
    >
      <button type="submit" aria-label={t('Search', 'Tìm kiếm')}>
        <Search size={18} />
      </button>
      <input
        ref={input}
        type="search"
        autoComplete="off"
        aria-keyshortcuts="/"
        placeholder={t('Search games…', 'Tìm trò chơi…')}
        aria-label={t('Search games', 'Tìm trò chơi')}
        value={query}
        maxLength={120}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      {query ? (
        <button
          type="button"
          aria-label={t('Clear search', 'Xóa tìm kiếm')}
          onClick={() => {
            setQuery('');
            input.current.focus();
          }}
        >
          <X size={16} />
        </button>
      ) : (
        <kbd aria-hidden="true">/</kbd>
      )}
      {show && (
        <div className="nav-results panel">
          {found.map((product) => (
            <Link key={product.id} to={'/game/' + product.id}>
              <Art src={product.cover} sizes="64px" alt="" />
              <span>{product.title}</span>
              <Price product={product} />
            </Link>
          ))}
          <Link to={go}>
            <Search size={17} />
            <span>
              {t('Search for', 'Tìm kiếm')} “{search}”
            </span>
          </Link>
        </div>
      )}
    </form>
  );
}

function CountLink({ to, label, count, children }) {
  return (
    <Link
      to={to}
      aria-label={count ? label + ' (' + count + ')' : label}
      title={label}
      className="icon-btn nav-count"
    >
      {children}
      {count > 0 && <span>{count}</span>}
    </Link>
  );
}

export function Header() {
  const { lang, setLang, t, user, cart, wishlist } = useStore();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const browse = pathname === '/search';
  const budget = browse && params.get('max') === '30';
  return (
    <header className="site-header">
      <a
        href="#main"
        className="skip-link"
        onClick={(event) => {
          const main = document.querySelector('main');
          if (!main) return;
          event.preventDefault();
          main.tabIndex = -1;
          main.focus();
        }}
      >
        {t('Skip to content', 'Tới nội dung')}
      </a>
      <div className="container nav-bar">
        <Logo />
        <nav aria-label={t('Main menu', 'Trình đơn chính')}>
          <Link to="/" aria-current={pathname === '/' ? 'page' : undefined}>
            {t('Discover', 'Khám phá')}
          </Link>
          <Link to="/search" aria-current={browse && !budget ? 'page' : undefined}>
            <LayoutGrid size={16} />
            {t('Browse', 'Cửa hàng')}
          </Link>
          <Link to="/search?max=30" aria-current={budget ? 'page' : undefined}>
            {t('Under $30', 'Dưới $30')}
          </Link>
        </nav>
        <HeaderSearch />
        <div className="nav-actions">
          <button
            type="button"
            className="nav-lang"
            onClick={() => setLang(lang === 'en' ? 'vi' : 'en')}
            aria-label={t('Switch to Vietnamese', 'Chuyển sang tiếng Anh')}
            title={t('Tiếng Việt', 'English')}
          >
            <Globe size={17} />
            {lang.toUpperCase()}
          </button>
          <CountLink to="/wishlist" label={t('Wishlist', 'Yêu thích')} count={wishlist.length}>
            <Heart size={21} />
          </CountLink>
          <CountLink to="/cart" label={t('Cart', 'Giỏ hàng')} count={cart.length}>
            <ShoppingCart size={21} />
          </CountLink>
          <Link
            className="btn secondary nav-account"
            to={user ? '/user' : '/user/signin'}
            aria-label={user ? t('Account', 'Tài khoản') : t('Sign in', 'Đăng nhập')}
          >
            <UserRound size={17} />
            <span>{user ? user.name : t('Sign in', 'Đăng nhập')}</span>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  const { user, t } = useStore();
  return (
    <footer className="site-footer">
      <div className="container">
        <Logo />
        <nav aria-label={t('Footer', 'Cuối trang')}>
          {user?.isAdmin && <Link to="/admin">{t('Admin', 'Quản trị')}</Link>}
          <Link to="/faq">{t('FAQ', 'Hỏi đáp')}</Link>
          <Link to="/terms-of-use">{t('Terms of use', 'Điều khoản sử dụng')}</Link>
          <Link to="/privacy-policy">{t('Privacy policy', 'Chính sách bảo mật')}</Link>
        </nav>
        <small>
          {t('Student project · Demo purchases only', 'Dự án sinh viên · Mua hàng mô phỏng')}
        </small>
      </div>
    </footer>
  );
}
