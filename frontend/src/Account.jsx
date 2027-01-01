import { lazy, Suspense, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  ShoppingCart,
  Bookmark,
  Eye,
  EyeOff,
  ArrowLeft,
  LogOut,
  Heart,
  Library,
  ReceiptText,
  Copy,
  Check,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api, money, useStore } from './state.jsx';
import { Art, GameGrid } from './store/Product.jsx';

const StripePayment = lazy(() => import('./StripePayment.jsx'));

export function Auth({ signup = false }) {
  const { user, t, acceptSession, notify } = useStore();
  const { state } = useLocation();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const next = state?.from || '/user';
  if (user) return <Navigate replace to={next} />;
  const title = signup ? t('Create account', 'Tạo tài khoản') : t('Sign in', 'Đăng nhập');
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      const session = await api(signup ? '/signup' : '/signin', 'POST', fields);
      if (state?.wish && !session.wishlist.includes(state.wish)) {
        try {
          const { wishlist } = await api('/wishlist/' + state.wish, 'PUT');
          session.wishlist = wishlist;
          notify({ text: t('Saved to wishlist', 'Đã thêm vào yêu thích') });
        } catch (e) {
          notify({ text: e.message, error: true });
        }
      }
      const saved = state?.moveFromCart && session.wishlist.includes(state.wish);
      acceptSession(session, saved ? state.wish : undefined);
      if (saved) notify({ text: t('Saved for later', 'Đã lưu để xem sau'), saved: true });
    } catch (e) {
      setError(
        e.status === 401
          ? t('Incorrect email or password.', 'Email hoặc mật khẩu chưa đúng.')
          : e.status === 409
            ? t('That email is already in use.', 'Email này đã được sử dụng.')
            : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="container section auth-layout">
      <div className="auth-panel panel">
        <form className="auth-form" onSubmit={submit}>
          <span className="eyebrow">Risen Gaming</span>
          <h1 className="page-title">{title}</h1>
          <p className="muted">
            {state?.wish
              ? t(
                  'Sign in to save this game to your wishlist.',
                  'Đăng nhập để lưu trò chơi này vào mục yêu thích.',
                )
              : t(
                  'Keep your wishlist and demo orders in one place.',
                  'Lưu danh sách yêu thích và đơn hàng mô phỏng của bạn.',
                )}
          </p>
          {signup && (
            <label>
              {t('Display name', 'Tên hiển thị')}
              <input className="input" name="name" autoComplete="nickname" required maxLength="60" />
            </label>
          )}
          <label>
            Email
            <input
              className="input"
              name="email"
              type="email"
              autoComplete="email"
              maxLength="254"
              required
            />
          </label>
          <div className="password-group">
            <label htmlFor="auth-password">{t('Password', 'Mật khẩu')}</label>
            <span className="password-field">
              <input
                className="input"
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                placeholder={signup ? t('At least 8 characters', 'Tối thiểu 8 ký tự') : ''}
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength="8"
                maxLength="128"
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={
                  showPassword ? t('Hide password', 'Ẩn mật khẩu') : t('Show password', 'Hiện mật khẩu')
                }
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn primary" disabled={busy}>
            {busy ? t('Please wait…', 'Đang xử lý…') : title}
            <ArrowRight size={18} />
          </button>
          <span>
            {signup
              ? t('Already registered?', 'Đã có tài khoản?')
              : t('New to Risen?', 'Bạn mới dùng Risen?')}{' '}
            <Link className="text-link" state={state} to={signup ? '/user/signin' : '/user/signup'}>
              {signup ? t('Sign in', 'Đăng nhập') : t('Create account', 'Tạo tài khoản')}
            </Link>
          </span>
        </form>
        <Art src="/media/18-hero.webp" alt="" />
      </div>
    </main>
  );
}

function Empty({ children }) {
  const { t } = useStore();
  return (
    <div className="panel blank">
      <p>{children}</p>
      <Link to="/search" className="btn primary">
        {t('Browse games', 'Xem trò chơi')}
        <ArrowRight size={17} />
      </Link>
    </div>
  );
}

export function Wishlist() {
  const { t, wishlist, products, addToCart, cart, owned } = useStore();
  const games = products.filter((p) => wishlist.includes(p.id));
  const available = games.filter((p) => !cart.includes(p.id) && !owned.includes(p.id));
  const amount = available.reduce((a, p) => a + p.priceCents, 0);
  return (
    <main className="container section">
      <h1 className="page-title">{t('Wishlist', 'Yêu thích')}</h1>
      {games.length ? (
        <>
          <div className="wish-toolbar panel">
            <span>
              {games.length} {t(games.length === 1 ? 'saved game' : 'saved games', 'trò chơi đã lưu')}
            </span>
            {available.length ? (
              <button className="btn primary" onClick={() => available.forEach((p) => addToCart(p.id))}>
                <ShoppingCart size={17} />
                {t('Add to cart', 'Thêm vào giỏ')} · {money(amount)}
              </button>
            ) : (
              <Link to="/cart" className="btn secondary">
                {t('View cart', 'Xem giỏ hàng')}
                <ArrowRight size={17} />
              </Link>
            )}
          </div>
          <GameGrid products={games} />
        </>
      ) : (
        <Empty>
          {t('Tap the heart on a game to save it here.', 'Nhấn trái tim trên trò chơi để lưu vào đây.')}
        </Empty>
      )}
    </main>
  );
}

export function Cart({ review = false }) {
  const { t, products, user, cart, removeFromCart, toggleWish, checkout, stripeEnabled, expire } = useStore();
  const { search, key } = useLocation();
  const navigate = useNavigate();
  const games = cart.map((id) => products.find((p) => p.id === id));
  const total = games.reduce((n, p) => n + p.priceCents, 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const id = await checkout(total);
      navigate('/order/' + id, { replace: true, state: { complete: true } });
    } catch (e) {
      if (e.status === 401) expire();
      else if (e.status === 409)
        setError(
          t(
            'Your cart changed. Refresh the page to check the latest prices and availability.',
            'Giỏ hàng đã thay đổi. Hãy tải lại để kiểm tra giá và tình trạng trò chơi.',
          ),
        );
      else
        setError(
          t(
            'We could not confirm this order. Refresh to see your latest purchases before retrying.',
            'Chưa thể xác nhận đơn hàng. Hãy tải lại và kiểm tra thư viện trước khi thử tiếp.',
          ),
        );
    } finally {
      setBusy(false);
    }
  }
  const loading = <p role="status">{t('Loading checkout…', 'Đang tải trang thanh toán…')}</p>;
  // A webhook can update the library before this page loads, leaving an empty cart.
  // Always handle returns first, including when the shopper had to sign back in.
  if (review && new URLSearchParams(search).has('stripe')) {
    return (
      <main className="container section receipt">
        <h1 className="page-title">{t('Stripe checkout', 'Thanh toán qua Stripe')}</h1>
        <Suspense fallback={loading}>
          <StripePayment key={search} query={search} />
        </Suspense>
      </main>
    );
  }

  return (
    <main className="container section">
      <h1 className="page-title">
        {review ? t('Review order', 'Kiểm tra đơn hàng') : t('Shopping cart', 'Giỏ hàng')}
      </h1>
      {games.length > 0 && (
        <ol className="checkout-progress" aria-label={t('Checkout progress', 'Tiến độ thanh toán')}>
          <li aria-current={!review ? 'step' : undefined}>
            <span>{review ? <Check size={15} /> : 1}</span>
            {t('Cart', 'Giỏ hàng')}
          </li>
          <li aria-current={review ? 'step' : undefined}>
            <span>2</span>
            {t('Review', 'Kiểm tra')}
          </li>
          <li>
            <span>3</span>
            {t('Receipt', 'Biên nhận')}
          </li>
        </ol>
      )}
      {!games.length ? (
        <Empty>{t('Your cart is empty.', 'Giỏ hàng của bạn đang trống.')}</Empty>
      ) : (
        <div className="basket-layout">
          <div>
            {games.map((game) => (
              <article key={game.id} className="line-item cart-line">
                <Link className="line-game" to={'/game/' + game.id}>
                  <Art src={game.cover} alt="" />
                  <div>
                    <strong>{game.title}</strong>
                    <span className="muted">PC · {t('Demo key', 'Mã mô phỏng')}</span>
                  </div>
                </Link>
                <strong>{money(game.priceCents)}</strong>
                {!review && (
                  <div className="line-actions">
                    <button
                      className="save-for-later"
                      onClick={() => toggleWish(game.id, true)}
                      aria-label={t('Save for later', 'Lưu để xem sau') + ' · ' + game.title}
                    >
                      <Bookmark size={16} />
                      {t('Save for later', 'Lưu để xem sau')}
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={t('Remove ', 'Xóa ') + game.title}
                      onClick={() => removeFromCart(game.id)}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                )}
              </article>
            ))}
            <Link className="back-link" to={review ? '/cart' : '/search'}>
              <ArrowLeft size={17} />
              {review ? t('Edit cart', 'Sửa giỏ hàng') : t('Continue shopping', 'Tiếp tục mua sắm')}
            </Link>
          </div>
          <section className="panel summary">
            <h2>{t('Order summary', 'Tóm tắt đơn hàng')}</h2>
            <div>
              <span>{t('Games', 'Trò chơi')}</span>
              {games.length}
            </div>
            <div>
              <strong>{t('Demo total', 'Tổng mô phỏng')}</strong>
              <strong>{money(total)}</strong>
            </div>
            {review && (
              <p className="checkout-identity">
                {t('Games will be added to', 'Trò chơi sẽ được thêm vào tài khoản')}{' '}
                <strong>{user.email}</strong>
              </p>
            )}
            {review && stripeEnabled ? (
              <Suspense fallback={loading}>
                <StripePayment key={key} total={total} />
              </Suspense>
            ) : (
              <>
                <p className="muted">
                  {t(
                    'Demo only. No payment will be taken. Codes cannot be redeemed.',
                    'Chỉ mô phỏng. Bạn sẽ không bị thu tiền. Các mã không có giá trị kích hoạt.',
                  )}
                </p>
                {error && (
                  <p role="alert" className="form-error">
                    {error}{' '}
                    <button className="text-link" onClick={() => location.reload()}>
                      {t('Refresh', 'Tải lại')}
                    </button>
                  </p>
                )}
                {review ? (
                  <button className="btn primary" onClick={submit} disabled={busy || !!error}>
                    <ShieldCheck size={18} />
                    {busy
                      ? t('Placing order…', 'Đang đặt hàng…')
                      : t('Place demo order', 'Đặt hàng mô phỏng')}
                  </button>
                ) : (
                  <Link
                    className="btn primary"
                    to={user ? '/cart/payment' : '/user/signin'}
                    state={{ from: '/cart/payment' }}
                  >
                    {user
                      ? t('Check out', 'Thanh toán')
                      : t('Sign in to check out', 'Đăng nhập để thanh toán')}
                    <ArrowRight size={18} />
                  </Link>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function DateLabel({ date }) {
  const { lang } = useStore();
  return (
    <time dateTime={date}>
      {new Date(date).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'medium' })}
    </time>
  );
}

export function Account() {
  const { t, user, orders, logout, owned, products } = useStore();
  const games = products.filter((p) => owned.includes(p.id));
  return (
    <main className="container section">
      <div className="profile">
        <div>
          <strong>{user.name}</strong> <span className="muted">{user.email}</span>
        </div>
        <Link className="btn secondary" to="/wishlist">
          <Heart size={16} />
          {t('Wishlist', 'Yêu thích')}
        </Link>
        {user.isAdmin && (
          <Link className="btn secondary" to="/admin">
            {t('Manage games', 'Quản lý trò chơi')}
          </Link>
        )}
        <button className="btn ghost" onClick={logout}>
          <LogOut size={16} />
          {t('Sign out', 'Đăng xuất')}
        </button>
      </div>
      <h1 className="page-title">{t('My library', 'Thư viện của tôi')}</h1>
      {!orders.length && (
        <Empty>
          {t(
            'Your demo games will appear here after checkout.',
            'Trò chơi sẽ xuất hiện tại đây sau khi bạn đặt hàng mô phỏng.',
          )}
        </Empty>
      )}
      {games.length > 0 && <GameGrid products={games} />}
      {orders.length > 0 && (
        <section className="receipts">
          <h2>{t('Orders & demo keys', 'Đơn hàng và mã mô phỏng')}</h2>
          {orders.map((order) => (
            <Link className="line-item" to={'/order/' + order.id} key={order.id}>
              <ReceiptText size={20} />
              <span>#{order.id}</span>
              <div className="receipt-info">
                {order.items.map((i) => i.title).join(', ')}
                <span className="muted">
                  <DateLabel date={order.createdAt} />
                </span>
              </div>
              <strong>{money(order.totalCents)}</strong>
              <ArrowRight size={17} />
            </Link>
          ))}
        </section>
      )}
    </main>
  );
}

function DemoCode({ code }) {
  const { t, notify } = useStore();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      notify({ text: t('Select the code to copy it manually.', 'Chọn mã để sao chép thủ công.') });
    }
  }
  return (
    <div className="code">
      <code>{code}</code>
      <button className="icon-btn" onClick={copy} aria-label={t('Copy demo code', 'Sao chép mã')}>
        {copied ? <Check size={17} /> : <Copy size={17} />}
      </button>
    </div>
  );
}

export function Receipt() {
  const { id } = useParams();
  const { state } = useLocation();
  const { t, orders } = useStore();
  const order = orders.find((o) => String(o.id) === id);
  return (
    <main className="container section receipt">
      {!order ? (
        <h1 className="page-title">{t('Order unavailable', 'Không tìm thấy đơn hàng')}</h1>
      ) : (
        <>
          {state?.complete && (
            <div className="complete-banner panel" role="status">
              <Check size={23} />
              <div>
                <strong>{t('Demo order complete', 'Đã đặt hàng mô phỏng')}</strong>
                <p>{t('Your games are now in your library.', 'Trò chơi đã được thêm vào thư viện.')}</p>
              </div>
            </div>
          )}
          <h1 className="page-title">
            {t('Order', 'Đơn hàng')} #{order.id}
          </h1>
          <DateLabel date={order.createdAt} />
          {order.paymentMethod === 'stripe_test' && (
            <p className="eyebrow">
              {t('Stripe test mode', 'Chế độ thử nghiệm Stripe')}
              {order.buyerType === 'business' && t(' · Business', ' · Doanh nghiệp')}
              {order.buyerType === 'individual' && t(' · Personal', ' · Cá nhân')}
            </p>
          )}
          <p className="muted">
            {t(
              'These sample codes cannot activate real games. No payment was taken.',
              'Các mã này không thể kích hoạt trò chơi. Bạn không bị thu tiền.',
            )}
          </p>
          {order.items.map((item) => (
            <div key={item.productId} className="line-item">
              <div className="receipt-info">
                <strong>{item.title}</strong>
                <DemoCode code={item.code} />
              </div>
              <strong>{money(item.priceCents)}</strong>
            </div>
          ))}
          <div className="line-item">
            <strong>{t('Demo total', 'Tổng mô phỏng')}</strong>
            <strong>{money(order.totalCents)}</strong>
          </div>
        </>
      )}
      <Link to="/user" className="btn primary">
        <Library size={18} />
        {t('My library', 'Thư viện của tôi')}
      </Link>
    </main>
  );
}
