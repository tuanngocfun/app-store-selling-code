import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Images, Languages, Library, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { api, money, useStore } from './state.jsx';
import { Art, description, genreLabel, matches } from './store/Product.jsx';
import './admin.css';

const priceFormat = '[0-9]{1,4}([.,][0-9]{1,2})?';
const validPrice = new RegExp('^' + priceFormat + '$');

function readFields(form) {
  const { price, screenshots, ...fields } = Object.fromEntries(new FormData(form));
  const [dollars, cents = ''] = price.split(/[.,]/);
  fields.priceCents = validPrice.test(price)
    ? Number(dollars) * 100 + Number(cents.padEnd(2, '0'))
    : null;
  fields.screenshots = screenshots
    .split('\n')
    .map((url) => url.trim())
    .filter(Boolean);
  fields.cover = fields.cover.trim();
  fields.hero = fields.hero.trim() || fields.cover;
  return fields;
}

function Preview({ draft }) {
  const { t, lang } = useStore();
  const [language, setLanguage] = useState(lang);
  const [cover, setCover] = useState(draft.cover);

  // Avoid sending a request per keystroke while a remote URL is being typed.
  useEffect(() => {
    const value = draft.cover || '';
    if (/^\/media\/[a-zA-Z0-9_-]+\.webp$/.test(value)) {
      setCover(value);
      return;
    }
    setCover('');
    if (!/^https:\/\//i.test(value)) return;
    const timer = setTimeout(() => setCover(value), 500);
    return () => clearTimeout(timer);
  }, [draft.cover]);

  const localize = (en, vi) => (language === 'vi' ? vi : en);
  return (
    <aside className="admin-preview" aria-label={t('Store preview', 'Xem trước trên cửa hàng')}>
      <div className="admin-bar">
        <span className="eyebrow">{t('Store preview', 'Xem trước')}</span>
        <div className="admin-languages">
          {['en', 'vi'].map((code) => (
            <button
              key={code}
              type="button"
              aria-pressed={language === code}
              onClick={() => setLanguage(code)}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="game-cover">
        <Art src={cover} alt="" />
      </div>
      <div className="game-summary" lang={language}>
        <h3>{draft.title?.trim() || localize('Game title', 'Tên trò chơi')}</h3>
        <span className="game-type">
          {genreLabel(draft.genre?.trim() || localize('Genre', 'Thể loại'), localize)} · PC
        </span>
        <span className="game-price">{draft.priceCents == null ? '—' : money(draft.priceCents)}</span>
      </div>
      <p lang={language}>{description(draft, language)}</p>
    </aside>
  );
}

function Editor({ game, close }) {
  const { t, products, setProducts, notify, expire } = useStore();
  const dialog = useRef(null);
  const [draft, setDraft] = useState(game);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editing = Boolean(game.id);
  const genres = [...new Set(products.map((product) => product.genre))];

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = readFields(event.currentTarget);
    if (!fields.title.trim() || !fields.genre.trim() || !fields.cover.trim()) {
      setError(t('Enter a title, genre and cover URL.', 'Nhập tên trò chơi, thể loại và URL ảnh bìa.'));
      return;
    }
    if (fields.screenshots.length > 8) {
      setError(t('Choose up to eight screenshots.', 'Chọn tối đa tám ảnh chụp màn hình.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { product } = await api(
        editing ? '/products/' + game.id : '/products',
        editing ? 'PATCH' : 'POST',
        fields,
      );
      setProducts((items) =>
        editing ? items.map((item) => (item.id === game.id ? product : item)) : [product, ...items],
      );
      notify({ text: t('Game saved', 'Đã lưu trò chơi') });
      close(true);
    } catch (err) {
      if (err.status === 401) expire();
      else
        setError(
          err.status === 400
            ? t(err.message, 'Kiểm tra các trường và đường dẫn ảnh. Hãy dùng ảnh có sẵn hoặc URL HTTPS.')
            : t('Unable to save. Please try again.', 'Không thể lưu. Vui lòng thử lại.'),
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="admin-modal panel"
      aria-labelledby="editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close(false);
      }}
    >
      <form onSubmit={submit} onChange={(event) => setDraft(readFields(event.currentTarget))}>
        <div className="admin-bar">
          <h2 id="editor-title">
            {editing ? t('Edit game', 'Sửa trò chơi') : t('Add game', 'Thêm trò chơi')}
          </h2>
          <button
            type="button"
            className="icon-btn"
            disabled={busy}
            aria-label={t('Close', 'Đóng')}
            onClick={() => close(false)}
          >
            <X size={21} />
          </button>
        </div>
        <div className="admin-editor">
          <fieldset disabled={busy}>
            <label className="admin-wide">
              {t('Game title', 'Tên trò chơi')} *
              <input
                className="input"
                name="title"
                autoFocus
                defaultValue={game.title}
                maxLength={120}
                required
              />
            </label>
            <label>
              {t('Genre', 'Thể loại')} *
              <input
                className="input"
                name="genre"
                defaultValue={game.genre}
                list="admin-genres"
                maxLength={60}
                required
              />
              <datalist id="admin-genres">
                {genres.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </label>
            <label>
              {t('Price (USD)', 'Giá (USD)')} *
              <input
                className="input"
                name="price"
                defaultValue={editing ? (game.priceCents / 100).toFixed(2) : ''}
                inputMode="decimal"
                pattern={priceFormat}
                placeholder="19.99"
                title={t('Enter a price from 0 to 9999.99.', 'Nhập giá từ 0 đến 9999,99.')}
                required
              />
            </label>
            <label>
              {t('Developer', 'Nhà phát triển')}
              <input className="input" name="developer" defaultValue={game.developer} maxLength={120} />
            </label>
            <label>
              {t('Publisher', 'Nhà phát hành')}
              <input className="input" name="publisher" defaultValue={game.publisher} maxLength={120} />
            </label>
            <label>
              {t('Description (English)', 'Mô tả (tiếng Anh)')}
              <textarea
                className="input"
                name="description"
                defaultValue={game.description}
                rows={4}
                maxLength={6000}
              />
            </label>
            <label>
              {t('Description (Vietnamese)', 'Mô tả (tiếng Việt)')}
              <textarea
                className="input"
                name="descriptionVi"
                defaultValue={game.descriptionVi}
                rows={4}
                maxLength={6000}
              />
            </label>
            <p className="admin-wide muted">
              {t(
                'Use HTTPS URLs or existing /media/ paths.',
                'Dùng URL HTTPS hoặc đường dẫn /media/ có sẵn.',
              )}
            </p>
            <label>
              {t('Cover URL', 'URL ảnh bìa')} *
              <input
                className="input"
                name="cover"
                list="admin-covers"
                defaultValue={game.cover}
                maxLength={2048}
                required
              />
              <datalist id="admin-covers">
                {products.map((p) => (
                  <option key={p.id} value={p.cover}>
                    {p.title}
                  </option>
                ))}
              </datalist>
            </label>
            <label>
              {t('Banner URL', 'URL ảnh nền')}
              <input
                className="input"
                name="hero"
                defaultValue={game.hero}
                placeholder={t('Defaults to cover', 'Mặc định dùng ảnh bìa')}
                maxLength={2048}
              />
            </label>
            <label className="admin-wide">
              {t(
                'Screenshots (up to 8 URLs, one per line)',
                'Ảnh chụp màn hình (tối đa 8 URL, mỗi dòng một URL)',
              )}
              <textarea
                className="input"
                name="screenshots"
                defaultValue={game.screenshots?.join('\n')}
                rows={3}
              />
            </label>
          </fieldset>
          <Preview draft={draft} />
        </div>
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-actions">
          <button className="btn secondary" type="button" disabled={busy} onClick={() => close(false)}>
            {t('Cancel', 'Hủy')}
          </button>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? t('Saving…', 'Đang lưu…') : t('Save game', 'Lưu trò chơi')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function Admin() {
  const { t, lang, products, setProducts, notify, expire } = useStore();
  const [game, setGame] = useState(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [genre, setGenre] = useState('');
  const [sort, setSort] = useState('new');
  const [view, setView] = useState('all');
  const genres = [...new Set(products.map((product) => product.genre))].sort((a, b) =>
    genreLabel(a, t).localeCompare(genreLabel(b, t), lang),
  );
  const views = {
    all: { icon: Library, title: t('All games', 'Tất cả trò chơi'), items: products },
    description: {
      icon: Languages,
      title: t('Missing translations', 'Thiếu bản dịch'),
      items: products.filter((p) => !p.descriptionVi || !p.description),
    },
    screenshots: {
      icon: Images,
      title: t('No screenshots', 'Thiếu ảnh chụp'),
      items: products.filter((p) => !p.screenshots?.length),
    },
  };
  const filtered = views[view].items.filter(
    (p) => (!genre || p.genre === genre) && matches(p, search.trim(), t),
  );
  if (sort === 'title') filtered.sort((a, b) => a.title.localeCompare(b.title, lang));
  if (sort === 'low') filtered.sort((a, b) => a.priceCents - b.priceCents);
  if (sort === 'high') filtered.sort((a, b) => b.priceCents - a.priceCents);
  if (sort === 'new') filtered.sort((a, b) => b.id - a.id);

  function selectView(next) {
    setView(next);
    setSearch('');
    setGenre('');
  }

  async function remove(product) {
    const message = t(
      'Remove “' + product.title + '” from the store?',
      'Xóa “' + product.title + '” khỏi cửa hàng?',
    );
    if (busy || !window.confirm(message)) return;
    setBusy(true);
    try {
      await api('/products/' + product.id, 'DELETE');
      setProducts((items) => items.filter((p) => p.id !== product.id));
      if (genre && !products.some((p) => p.id !== product.id && p.genre === genre)) setGenre('');
      notify({ text: t('Game removed', 'Đã xóa trò chơi') });
    } catch (err) {
      if (err.status === 401) expire();
      else
        notify({
          text: t('Unable to remove the game.', 'Không thể xóa trò chơi.'),
          error: true,
        });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container section">
      <div className="admin-bar">
        <h1 className="page-title">{t('Manage games', 'Quản lý trò chơi')}</h1>
        <button className="btn primary" disabled={busy} onClick={() => setGame({})}>
          <Plus size={18} />
          {t('Add game', 'Thêm trò chơi')}
        </button>
      </div>
      <div className="admin-stats">
        {Object.entries(views).map(([key, { icon: Icon, title, items }]) => (
          <button
            key={key}
            className="panel"
            aria-pressed={view === key}
            aria-label={title}
            onClick={() => selectView(key)}
          >
            <Icon size={20} aria-hidden="true" />
            <strong>{items.length}</strong>
            <span>{title}</span>
          </button>
        ))}
      </div>
      <div className="panel admin-list">
        <div className="admin-filters">
          <label>
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              className="input"
              aria-label={t('Filter games', 'Lọc trò chơi')}
              placeholder={t('Title, studio or publisher', 'Tên trò chơi hoặc hãng')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <select
            className="input"
            aria-label={t('Filter by genre', 'Lọc theo thể loại')}
            value={genre}
            onChange={(event) => setGenre(event.target.value)}
          >
            <option value="">
              {t('All genres', 'Tất cả thể loại')} ({genres.length})
            </option>
            {genres.map((item) => (
              <option key={item} value={item}>
                {genreLabel(item, t)}
              </option>
            ))}
          </select>
          <select
            className="input"
            aria-label={t('Sort games', 'Sắp xếp trò chơi')}
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="new">{t('Newest first', 'Mới nhất')}</option>
            <option value="title">{t('Title A–Z', 'Tên A–Z')}</option>
            <option value="low">{t('Price low to high', 'Giá thấp đến cao')}</option>
            <option value="high">{t('Price high to low', 'Giá cao đến thấp')}</option>
          </select>
        </div>
        <div className="admin-count muted">
          <span role="status">
            {filtered.length} / {products.length} {t('games', 'trò chơi')}
          </span>
          {(search || genre || view !== 'all') && (
            <button className="text-link" onClick={() => selectView('all')}>
              {t('Clear filters', 'Xóa bộ lọc')}
            </button>
          )}
        </div>
        {!filtered.length && <p className="muted">{t('No games found.', 'Không tìm thấy trò chơi.')}</p>}
        {filtered.map((product) => (
          <div className="admin-row" key={product.id}>
            <Art src={product.cover} alt="" width="96" height="54" loading="lazy" />
            <div>
              <Link to={'/game/' + product.id}>
                <strong>{product.title}</strong>
              </Link>
              <p className="muted">
                {genreLabel(product.genre, t)}
                {product.developer && ' · ' + product.developer}
              </p>
            </div>
            <span className="admin-price">{money(product.priceCents)}</span>
            <button
              className="btn secondary"
              disabled={busy}
              aria-label={t('Edit ', 'Sửa ') + product.title}
              onClick={() => setGame(product)}
            >
              <Pencil size={16} />
              <span>{t('Edit', 'Sửa')}</span>
            </button>
            <button
              className="icon-btn admin-delete"
              disabled={busy}
              aria-label={t('Remove ', 'Xóa ') + product.title}
              onClick={() => remove(product)}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </div>
      {game && (
        <Editor
          game={game}
          close={(saved) => {
            setGame(null);
            if (saved) selectView('all');
          }}
        />
      )}
    </main>
  );
}
