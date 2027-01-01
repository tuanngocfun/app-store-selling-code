import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, X } from 'lucide-react';

const Store = createContext(null);
const guest = { user: null, orders: [], wishlist: [] };
const shopper = ({ user, demo }) => user && (demo ? demo + '.' + user.id : user.id);
const storageKey = (id) => 'risen.cart.' + (id || 'guest');
const format = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents) => format.format(cents / 100);
export const useStore = () => useContext(Store);

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Browsing still works without persistent storage. */
  }
}

function savedCart(id) {
  const cart = read(storageKey(id), []);
  return Array.isArray(cart) ? cart.filter(Number.isSafeInteger) : [];
}

export async function api(path, method = 'GET', body, signal = AbortSignal.timeout(90000)) {
  const response = await fetch('/api' + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'Something went wrong. Please try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function StoreProvider({ children }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [recentIds, setRecentIds] = useState([]);
  const [lang, setLang] = useState(() => (read('risen.language', 'en') === 'vi' ? 'vi' : 'en'));
  const t = (en, vi) => (lang === 'vi' ? vi : en);
  const [products, setProducts] = useState([]);
  const [session, setSession] = useState(guest);
  const [ids, setIds] = useState([]);
  const [status, setStatus] = useState('loading');
  const [notice, notify] = useState(null);
  const account = shopper(session);
  const recentKey = 'risen.recent.' + (account || 'guest');
  useEffect(() => {
    if (status !== 'ready') return;
    const previous = read(recentKey, []);
    const current = Array.isArray(previous) ? previous.filter(Number.isSafeInteger) : [];
    const id = Number(pathname.match(/^\/game\/(\d+)\/?$/)?.[1]);
    if (products.some((game) => game.id === id)) {
      const updated = [id, ...current.filter((item) => item !== id)].slice(0, 4);
      setRecentIds(updated);
      save(recentKey, updated);
    } else setRecentIds(current);
  }, [pathname, recentKey, products, status]);

  function clearRecent() {
    save(recentKey, []);
    setRecentIds([]);
  }

  const pendingWishes = useRef(new Set());
  const { user, orders } = session;
  const wishlist = session.wishlist.filter((id) => products.some((product) => product.id === id));
  const owned = orders.flatMap((order) => order.items.map((item) => item.productId));
  const cart = ids.filter((id) => !owned.includes(id) && products.some((p) => p.id === id));

  useEffect(() => {
    document.documentElement.lang = lang;
    save('risen.language', lang);
  }, [lang]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(null), 3800);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (status !== 'loading') return;
    let active = true;
    Promise.all([api('/products'), api('/session')])
      .then(([catalog, data]) => {
        if (!active) return;
        setProducts(catalog.products);
        setSession(data);
        setIds(savedCart(shopper(data)));
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('failed');
      });
    return () => {
      active = false;
    };
  }, [status]);

  useEffect(() => {
    if (status === 'ready') save(storageKey(account), ids);
  }, [ids, status, account]);

  function addToCart(id) {
    if (owned.includes(id)) return navigate('/user');
    if (cart.includes(id)) return navigate('/cart');
    setIds((items) => [...new Set([...items, id])]);
    notify({ text: t('Added to cart', 'Đã thêm vào giỏ'), cart: true });
  }

  function removeFromCart(id) {
    setIds((previous) => previous.filter((item) => item !== id));
    notify({ text: t('Removed from cart', 'Đã xóa khỏi giỏ hàng'), undo: id });
  }

  function acceptSession(data, savedId) {
    if (!savedId) notify(null);
    setSession(data);
    const previous = savedCart(shopper(data));
    const purchased = data.orders.flatMap((o) => o.items.map((i) => i.productId));
    setIds([...new Set([...previous, ...cart])].filter((id) => !purchased.includes(id) && id !== savedId));
    save(storageKey(), []);
  }

  // Reconcile only the signed-in buyer's confirmed order. Another tab might
  // have added items to the cart while the shopper was away on Stripe.
  function applyStripeOrder(data, orderId) {
    if (!account || account !== shopper(data)) return false;
    const order = data.orders.find((item) => item.id === orderId);
    if (order?.paymentMethod !== 'stripe_test') return false;
    const bought = new Set(order.items.map((item) => item.productId));
    setSession(data);
    setIds((previous) => previous.filter((id) => !bought.has(id)));
    return true;
  }

  async function logout() {
    try {
      await api('/logout', 'POST');
      notify(null);
      setSession({ ...guest, demo: session.demo, stripeEnabled: session.stripeEnabled });
      setIds([]);
      navigate('/', { replace: true });
    } catch (e) {
      notify({ text: e.message, error: true });
    }
  }

  function expire() {
    setSession({ ...guest, demo: session.demo, stripeEnabled: session.stripeEnabled });
    setIds(cart);
    navigate('/user/signin', { state: { from: location.pathname + location.search } });
  }

  async function toggleWish(id, moveFromCart = false) {
    if (!user)
      return navigate('/user/signin', {
        state: { from: location.pathname + location.search, wish: id, moveFromCart },
      });
    if (pendingWishes.current.has(id)) return;
    pendingWishes.current.add(id);
    try {
      const remove = !moveFromCart && wishlist.includes(id);
      await api('/wishlist/' + id, remove ? 'DELETE' : 'PUT');
      setSession((current) =>
        current.user?.id !== user.id
          ? current
          : {
              ...current,
              wishlist: remove
                ? current.wishlist.filter((value) => value !== id)
                : [...new Set([...current.wishlist, id])],
            },
      );
      if (moveFromCart) setIds((previous) => previous.filter((item) => item !== id));
      notify({
        saved: moveFromCart,
        text: remove
          ? t('Removed from wishlist', 'Đã bỏ yêu thích')
          : t('Saved to wishlist', 'Đã thêm vào yêu thích'),
      });
    } catch (e) {
      if (e.status === 401) expire();
      else notify({ text: e.message, error: true });
    } finally {
      pendingWishes.current.delete(id);
    }
  }

  async function checkout(expectedTotalCents) {
    const { order } = await api('/checkout', 'POST', { productIds: cart, expectedTotalCents });
    setSession((current) =>
      current.user?.id !== user.id
        ? current
        : {
            ...current,
            orders: [order, ...current.orders],
            wishlist: current.wishlist.filter((id) => !cart.includes(id)),
          },
    );
    setIds((previous) => previous.filter((id) => !cart.includes(id)));
    return order.id;
  }

  if (status !== 'ready')
    return (
      <main className="startup">
        <strong>RISEN</strong>
        {status === 'loading' ? (
          <p role="status">{t('Loading games…', 'Đang tải trò chơi…')}</p>
        ) : (
          <>
            <p role="alert">{t('Unable to load the store.', 'Không thể tải cửa hàng.')}</p>
            <button className="btn primary" onClick={() => setStatus('loading')}>
              {t('Try again', 'Thử lại')}
            </button>
          </>
        )}
      </main>
    );

  return (
    <Store.Provider
      value={{
        products,
        setProducts,
        lang,
        setLang,
        t,
        user,
        cart,
        wishlist,
        owned,
        orders,
        addToCart,
        removeFromCart,
        recentIds,
        clearRecent,
        toggleWish,
        logout,
        acceptSession,
        checkout,
        stripeEnabled: session.stripeEnabled === true,
        applyStripeOrder,
        expire,
        notify,
      }}
    >
      {session.demo && (
        <aside className="demo-banner">
          {t(
            'Temporary demo · Use test details. Accounts and orders may reset on restart.',
            'Bản dùng thử · Hãy dùng dữ liệu mẫu. Tài khoản và đơn hàng có thể bị xóa khi máy chủ khởi động lại.',
          )}
        </aside>
      )}
      {children}
      {notice && (
        <div className="notice panel" role={notice.error ? 'alert' : 'status'}>
          {!notice.error && <CheckCircle2 size={19} />} {notice.text}
          {notice.undo && (
            <button
              className="text-link"
              onClick={() => {
                setIds((items) => [...new Set([...items, notice.undo])]);
                notify(null);
              }}
            >
              {t('Undo', 'Hoàn tác')}
            </button>
          )}
          {notice.saved && (
            <Link to="/wishlist" onClick={() => notify(null)}>
              {t('Wishlist', 'Yêu thích')}
            </Link>
          )}
          {notice.cart && (
            <Link to="/cart" onClick={() => notify(null)}>
              {t('View cart', 'Xem giỏ hàng')}
            </Link>
          )}
          <button className="icon-btn" aria-label={t('Dismiss', 'Đóng')} onClick={() => notify(null)}>
            <X size={17} />
          </button>
        </div>
      )}
    </Store.Provider>
  );
}
