import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Gamepad2,
  Map as MapIcon,
  Monitor,
  Swords,
  WandSparkles,
  Zap,
} from 'lucide-react';
import { useStore } from '../state.jsx';
import { Art, CartButton, GameGrid, description, genreLabel } from './Product.jsx';

function Featured({ games }) {
  const { t, lang } = useStore();
  const touchStart = useRef(null);
  const [slide, setSlide] = useState(0);
  const current = slide % games.length;
  const product = games[current];
  const url = '/game/' + product.id;
  const move = (delta) => setSlide((current + games.length + delta) % games.length);
  function swipe(event) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || event.touches.length) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - start.clientX;
    const dy = end.clientY - start.clientY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
  }
  return (
    <section
      className="featured-game"
      onTouchStart={(event) => {
        touchStart.current = event.touches.length === 1 ? event.touches[0] : null;
      }}
      onTouchEnd={swipe}
      aria-label={t('Featured games', 'Trò chơi nổi bật')}
    >
      <Link to={url} tabIndex={-1} aria-hidden="true" className="featured-art" key={product.id}>
        <Art src={product.hero || product.cover} alt="" fetchPriority="high" />
      </Link>
      <div className="feature-content" aria-live="polite" aria-atomic="true">
        <div className="feature-meta">
          <strong className="eyebrow">
            <Zap size={15} fill="currentColor" />
            {t('Featured', 'Nổi bật')}
          </strong>
          <Monitor size={15} /> PC <span>·</span> {genreLabel(product.genre, t)}
        </div>
        <h1 className={product.title.length > 25 ? 'long-title' : ''}>
          <Link to={url}>{product.title}</Link>
        </h1>
        <p>{description(product, lang)}</p>
        <div className="feature-actions">
          <CartButton product={product} showPrice />
          <Link className="btn ghost" to={url}>
            {t('View details', 'Chi tiết')}
            <ArrowRight size={17} />
          </Link>
        </div>
      </div>
      {games.length > 1 && (
        <div className="feature-controls">
          <div className="feature-dots">
            {games.map((game, i) => (
              <button
                type="button"
                key={game.id}
                title={game.title}
                aria-label={game.title}
                aria-pressed={current === i}
                onClick={() => setSlide(i)}
              />
            ))}
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Previous game', 'Trò chơi trước')}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Next game', 'Trò chơi tiếp theo')}
            onClick={() => move(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
    </section>
  );
}

function Shelf({ title, to, games }) {
  const { t } = useStore();
  if (!games.length) return null;
  return (
    <section className="store-shelf">
      <div className="shelf-heading">
        <h2>{title}</h2>
        <Link to={to}>
          {t('View all', 'Xem tất cả')} <ArrowRight size={16} />
        </Link>
      </div>
      <GameGrid products={games} />
    </section>
  );
}

const genreIcons = new Map([
  ['Action', Swords],
  ['Adventure', MapIcon],
  ['RPG', WandSparkles],
  ['Shooter', Crosshair],
]);

export function Home() {
  const { products, t, recentIds, clearRecent } = useStore();
  const byId = new Map(products.map((p) => [p.id, p]));
  const pick = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
  const recent = pick(recentIds);
  const featured = pick([22, 17, 19, 13]);
  const staff = pick([19, 13, 17, 14]);
  const budget = products.filter((game) => game.priceCents < 3000 && !staff.includes(game));
  const genres = [...new Set(products.map((p) => p.genre))];

  if (!products.length)
    return (
      <main className="container section">
        <h1 className="page-title">{t('No games available', 'Chưa có trò chơi')}</h1>
      </main>
    );
  return (
    <main className="container discover">
      <Featured games={featured.length ? featured : products.slice(0, 4)} />
      <Shelf
        title={t('Staff picks', 'Lựa chọn của Risen')}
        to="/search"
        games={staff.length ? staff : products.slice(0, 4)}
      />
      {recent.length > 0 && (
        <section className="store-shelf">
          <div className="shelf-heading">
            <h2>{t('Recently viewed', 'Đã xem gần đây')}</h2>
            <button className="muted" onClick={clearRecent}>
              {t('Clear history', 'Xóa lịch sử')}
            </button>
          </div>
          <GameGrid products={recent} />
        </section>
      )}
      <Shelf title={t('Under $30', 'Dưới $30')} to="/search?max=30" games={budget.slice(0, 4)} />
      <section className="store-shelf">
        <h2>{t('Browse by genre', 'Khám phá theo thể loại')}</h2>
        <div className="game-grid">
          {genres.map((genre) => {
            const Icon = genreIcons.get(genre) || Gamepad2;
            return (
              <Link
                key={genre}
                className="genre-link panel"
                to={'/search?genre=' + encodeURIComponent(genre)}
              >
                <Icon size={23} />
                {genreLabel(genre, t)}
                <ArrowRight size={16} />
              </Link>
            );
          })}
        </div>
      </section>
    </main>
  );
}
