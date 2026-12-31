import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDownUp, SearchX } from 'lucide-react';
import { useStore } from '../state.jsx';
import { GameGrid, genreLabel, matches } from './Product.jsx';

export function Browse() {
  const { products, t, lang } = useStore();
  const [params, setParams] = useSearchParams();
  const query = params.get('q')?.trim() || '';
  const genre = params.get('genre');
  const budget = params.get('max') === '30';
  const sort = params.get('sort');
  const genres = [...new Set(products.map((p) => p.genre))];
  const update = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  const results = products.filter(
    (p) => (!genre || p.genre === genre) && (!budget || p.priceCents < 3000) && matches(p, query, t),
  );
  if (sort === 'low') results.sort((a, b) => a.priceCents - b.priceCents);
  if (sort === 'high') results.sort((a, b) => b.priceCents - a.priceCents);
  if (sort === 'title') results.sort((a, b) => a.title.localeCompare(b.title, lang));

  return (
    <main className="container section game-results">
      <h1 className="page-title">
        {query
          ? t('Results for ', 'Kết quả cho ') + '“' + query + '”'
          : t('Browse games', 'Khám phá trò chơi')}
      </h1>
      <div className="game-filters">
        <button type="button" aria-pressed={!genre} onClick={() => update('genre', null)}>
          {t('All genres', 'Mọi thể loại')}
        </button>
        {genres.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={genre === value}
            onClick={() => update('genre', genre === value ? null : value)}
          >
            {genreLabel(value, t)}
          </button>
        ))}
        <label>
          <input type="checkbox" checked={budget} onChange={() => update('max', budget ? null : '30')} />
          {t('Under $30', 'Dưới $30')}
        </label>
      </div>
      <div className="sort-bar">
        <span role="status">
          {results.length} {t(results.length === 1 ? 'game' : 'games', 'trò chơi')}
        </span>
        <label>
          <ArrowDownUp size={15} />
          <select
            aria-label={t('Sort games', 'Sắp xếp trò chơi')}
            value={sort || ''}
            onChange={(event) => update('sort', event.target.value)}
          >
            <option value="">{t('Recommended', 'Đề xuất')}</option>
            <option value="title">{t('Title A–Z', 'Tên A–Z')}</option>
            <option value="low">{t('Price low to high', 'Giá thấp đến cao')}</option>
            <option value="high">{t('Price high to low', 'Giá cao đến thấp')}</option>
          </select>
        </label>
      </div>
      {results.length ? (
        <GameGrid products={results} />
      ) : (
        <section className="no-games panel">
          <SearchX size={36} />
          <h2>{t('No matching games', 'Không có trò chơi phù hợp')}</h2>
          <p className="muted">
            {t('Try a shorter search or clear your filters.', 'Thử từ khóa ngắn hơn hoặc xóa bộ lọc.')}
          </p>
          <Link className="btn primary" to="/search">
            {t('See all games', 'Xem tất cả trò chơi')}
          </Link>
        </section>
      )}
    </main>
  );
}
