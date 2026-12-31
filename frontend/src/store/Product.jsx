import React, { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  Gamepad2,
  Heart,
  Monitor,
  ShoppingCart,
  X,
} from 'lucide-react';
import { variants } from '../../../scripts/responsive.mjs';
import { money, useStore } from '../state.jsx';

const viGenres = new Map([
  ['Adventure', 'Phiêu lưu'],
  ['Action', 'Hành động'],
  ['RPG', 'Nhập vai'],
  ['Shooter', 'Bắn súng'],
  ['Sports', 'Thể thao'],
  ['Strategy', 'Chiến thuật'],
]);

export function genreLabel(genre, t) {
  return t(genre, viGenres.get(genre) || genre);
}

export function description(product, lang) {
  return lang === 'vi' && product.descriptionVi ? product.descriptionVi : product.description;
}

// Accommodate unaccented Vietnamese queries and inconsistent game-title punctuation.
function normalize(value) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('đ', 'd')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function matches(product, query, t) {
  const fields = [
    product.title,
    product.genre,
    genreLabel(product.genre, t),
    product.developer,
    product.publisher,
  ];
  const term = normalize(query);
  return !query || Boolean(term && normalize(fields.join(' ')).includes(term));
}

export function Art({ src, alt, sizes, ...props }) {
  const [failed, setFailed] = useState(null);
  if (!src || failed === src)
    return (
      <span className="art-placeholder" role="img" aria-hidden={!alt} aria-label={alt || undefined}>
        <Gamepad2 size={36} />
      </span>
    );
  // Vite's development server only serves the original files. External admin URLs
  // and arbitrary media names also fall back to the original source.
  const candidates = import.meta.env.PROD ? variants(src) : [];
  const srcSet = candidates.map((image) => image.src + ' ' + image.width + 'w').join(', ');
  const displaySize =
    sizes ||
    (src.endsWith('-cover.webp') ? '(max-width: 600px) 44vw, 640px' : '(max-width: 600px) 92vw, 1600px');
  return (
    <img
      {...props}
      sizes={srcSet ? displaySize : undefined}
      srcSet={srcSet || undefined}
      src={src}
      alt={alt}
      onError={() => setFailed(src)}
    />
  );
}

export function Price({ product }) {
  return <span className="game-price">{money(product.priceCents)}</span>;
}

function WishButton({ product }) {
  const { t, wishlist, toggleWish, owned } = useStore();
  if (owned.includes(product.id)) return null;
  const saved = wishlist.includes(product.id);
  const label = saved
    ? t('Remove from wishlist', 'Bỏ yêu thích')
    : t('Add to wishlist', 'Thêm vào yêu thích');
  return (
    <button
      type="button"
      onClick={() => toggleWish(product.id)}
      aria-label={label + ' · ' + product.title}
      title={label}
      aria-pressed={saved}
      className="icon-btn game-wish"
    >
      <Heart fill={saved ? 'currentColor' : 'none'} size={18} />
    </button>
  );
}

export function CartButton({ product, showPrice = false }) {
  const { t, cart, owned, addToCart } = useStore();
  const classes = 'btn primary game-cta';
  if (owned.includes(product.id))
    return (
      <Link to="/user" className={classes}>
        <BookOpen size={18} />
        {t('In library', 'Đã sở hữu')}
      </Link>
    );
  if (cart.includes(product.id))
    return (
      <Link to="/cart" className={classes}>
        <Check size={18} />
        {t('View cart', 'Xem giỏ hàng')}
      </Link>
    );
  return (
    <button type="button" className={classes} onClick={() => addToCart(product.id)}>
      <ShoppingCart size={18} />
      {t('Add to cart', 'Thêm vào giỏ')}
      {showPrice && <Price product={product} />}
    </button>
  );
}

export function GameCard({ product }) {
  const { t, owned } = useStore();
  return (
    <article className="game-card">
      <Link to={'/game/' + product.id}>
        <div className="game-cover">
          <Art src={product.cover} loading="lazy" alt="" />
        </div>
        <div className="game-summary">
          <h3>{product.title}</h3>
          <span className="game-type">
            {genreLabel(product.genre, t)}
            <span>·</span>PC
          </span>
          {owned.includes(product.id) ? (
            <span className="game-owned">
              <Check size={14} />
              {t('Owned', 'Đã có')}
            </span>
          ) : (
            <Price product={product} />
          )}
        </div>
      </Link>
      <WishButton product={product} />
    </article>
  );
}

export function GameGrid({ products }) {
  return (
    <div className="game-grid">
      {products.map((product) => (
        <GameCard product={product} key={product.id} />
      ))}
    </div>
  );
}

function Gallery({ product }) {
  const { t } = useStore();
  const [selected, setSelected] = useState(0);
  const dialog = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const images = [...new Set([product.hero || product.cover, ...(product.screenshots || [])])];
  const alt = (i) => product.title + ' · ' + (i + 1) + '/' + images.length;
  const move = (delta) => setSelected((i) => (i + delta + images.length) % images.length);
  const controls = images.length > 1 && (
    <>
      <button
        type="button"
        className="icon-btn prev"
        onClick={() => move(-1)}
        aria-label={t('Previous image', 'Ảnh trước')}
      >
        <ChevronLeft />
      </button>
      <button
        type="button"
        className="icon-btn next"
        onClick={() => move(1)}
        aria-label={t('Next image', 'Ảnh sau')}
      >
        <ChevronRight />
      </button>
    </>
  );

  return (
    <div
      className="game-gallery"
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') move(-1);
        if (event.key === 'ArrowRight') move(1);
      }}
    >
      <button
        type="button"
        className="large-art"
        aria-label={t('Expand image', 'Phóng to ảnh')}
        onClick={() => {
          setExpanded(true);
          dialog.current.showModal();
        }}
      >
        <Art src={images[selected]} alt={alt(selected)} fetchPriority="high" />
        <Expand size={21} />
      </button>
      {images.length > 1 && (
        <div className="gallery-strip">
          {images.map((src, index) => (
            <button
              type="button"
              key={src}
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
            >
              <Art src={src} alt={alt(index)} sizes="(max-width: 600px) 20vw, 185px" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      <dialog
        ref={dialog}
        onClose={() => setExpanded(false)}
        aria-label={product.title}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current.close();
        }}
      >
        <button
          type="button"
          className="icon-btn close"
          onClick={() => dialog.current.close()}
          aria-label={t('Close', 'Đóng')}
        >
          <X />
        </button>
        {expanded && <Art src={images[selected]} alt={alt(selected)} sizes="100vw" />}
        {controls}
      </dialog>
    </div>
  );
}

export function Detail() {
  const { t, products, lang } = useStore();
  const { id } = useParams();
  const product = products.find((p) => String(p.id) === id);
  const back = (
    <Link className="game-back" to="/search">
      <ArrowLeft size={17} />
      {t('All games', 'Tất cả trò chơi')}
    </Link>
  );
  if (!product)
    return (
      <main className="container section">
        {back}
        <h1 className="page-title">{t('Game unavailable', 'Trò chơi không có sẵn')}</h1>
      </main>
    );
  const related = products.filter((p) => p.id !== product.id && p.genre === product.genre).slice(0, 4);
  const about = description(product, lang);
  return (
    <main className="container section">
      {back}
      <div className="game-detail">
        <Gallery product={product} key={product.id} />
        <section>
          <div className="game-platform">
            <Monitor size={16} /> PC
            <span>·</span>
            <Link to={'/search?genre=' + encodeURIComponent(product.genre)}>
              {genreLabel(product.genre, t)}
            </Link>
          </div>
          <h1>{product.title}</h1>
          {about && <p>{about}</p>}
          <Price product={product} />
          <div className="detail-actions">
            <CartButton product={product} />
            <WishButton product={product} />
          </div>
          <Link className="demo-notice" to="/faq">
            {t('Demo checkout · No real charges', 'Thanh toán mô phỏng · Không thu tiền')}
          </Link>
          <dl>
            {product.developer && (
              <div>
                <dt>{t('Developer', 'Nhà phát triển')}</dt>
                <dd>{product.developer}</dd>
              </div>
            )}
            {product.publisher && (
              <div>
                <dt>{t('Publisher', 'Nhà phát hành')}</dt>
                <dd>{product.publisher}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>
      {related.length > 0 && (
        <section className="store-shelf">
          <h2>{t('More like this', 'Trò chơi tương tự')}</h2>
          <GameGrid products={related} />
        </section>
      )}
    </main>
  );
}
