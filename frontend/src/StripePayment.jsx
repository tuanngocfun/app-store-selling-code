import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { api, useStore } from './state.jsx';
import './stripe.css';

const retryDelays = [1500, 3000, 5000];

function stripeDestination(url) {
  const target = new URL(url);
  if (
    target.protocol !== 'https:' ||
    target.host !== 'checkout.stripe.com' ||
    target.username ||
    target.password
  ) {
    throw new Error('Invalid checkout destination');
  }
  return target.href;
}

function message(state, t) {
  switch (state) {
    case 'checking':
      return t('Checking your order with the store…', 'Đang xác minh đơn hàng với cửa hàng…');
    case 'pending':
      return t(
        'Confirmation is still pending. Check your library before trying another payment.',
        'Đơn hàng vẫn chờ xác nhận. Hãy kiểm tra thư viện trước khi thanh toán lại.',
      );
    case 'review':
      return t(
        'This order needs review. Please contact the store before paying again.',
        'Cửa hàng cần kiểm tra đơn hàng này. Vui lòng liên hệ cửa hàng trước khi thanh toán lại.',
      );
    case 'cancelled':
      return t(
        'You left Stripe. Your cart is saved. To resume, use the same games and buyer type. To change them, close the open checkout first.',
        'Bạn đã rời Stripe. Giỏ hàng vẫn được lưu. Để tiếp tục, hãy giữ nguyên trò chơi và loại người mua. Để thay đổi, hãy đóng phiên thanh toán trước.',
      );
    case 'closed':
      return t('Checkout closed. Your cart is saved.', 'Đã đóng phiên thanh toán. Giỏ hàng vẫn được lưu.');
    case 'expired':
      return t(
        'This checkout expired. You can review your cart and start again.',
        'Phiên thanh toán đã hết hạn. Bạn có thể kiểm tra giỏ hàng và bắt đầu lại.',
      );
    case 'conflict':
      return t(
        'Check for a change in price or availability. If you have an open checkout, use the same cart and buyer type or close it first.',
        'Hãy kiểm tra lại giá và tình trạng trò chơi. Nếu có phiên thanh toán đang mở, hãy giữ nguyên giỏ hàng và loại người mua hoặc đóng phiên đó trước.',
      );
    case 'startFailed':
      return t(
        'Could not open Stripe. Your cart is saved. Try again or close the open checkout to start over.',
        'Không thể mở Stripe. Giỏ hàng vẫn được lưu. Hãy thử lại hoặc đóng phiên thanh toán đang mở để bắt đầu lại.',
      );
    case 'closeFailed':
      return t(
        'We could not confirm the checkout was closed. Check your library or try closing it again.',
        'Chưa thể xác nhận phiên thanh toán đã đóng. Hãy kiểm tra thư viện hoặc thử đóng phiên lại.',
      );
    case 'unavailable':
      return t(
        'This checkout is unavailable for your account. Check your library for recent orders.',
        'Tài khoản của bạn không có phiên thanh toán này. Hãy xem các đơn hàng gần đây trong thư viện.',
      );
    default:
      return t(
        'We could not verify this order. Check your library before trying another payment.',
        'Chưa thể xác minh đơn hàng này. Hãy kiểm tra thư viện trước khi thanh toán lại.',
      );
  }
}

export default function StripePayment({ total, query }) {
  const { t, cart, stripeEnabled, applyStripeOrder, expire } = useStore();
  const navigate = useNavigate();
  const params = new URLSearchParams(query);
  const outcome = params.get('stripe');
  const sessionId = params.get('session_id');
  const canCheck = stripeEnabled && outcome === 'success' && /^cs_test_[a-zA-Z0-9]{1,200}$/.test(sessionId);
  const [state, setState] = useState(() => {
    if (!query) return 'ready';
    if (!stripeEnabled) return 'unavailable';
    if (outcome === 'cancelled') return 'cancelled';
    return canCheck ? 'checking' : 'unavailable';
  });
  const belowMinimum = total < 50;
  const [buyerType, setBuyerType] = useState('individual');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const submission = useRef(null);

  // A return URL is only a lookup hint. Both status and the shopper's updated
  // library must agree before we remove anything from the saved cart.
  async function reconcile(result, signal) {
    if (result.status === 'paid' && Number.isSafeInteger(result.orderId)) {
      const data = await api('/session', 'GET', undefined, signal);
      if (signal.aborted) return;
      if (!applyStripeOrder(data, result.orderId)) return 'unverified';
      navigate('/order/' + result.orderId, { replace: true, state: { complete: true } });
      return;
    }
    return ['pending', 'expired', 'review'].includes(result.status) ? result.status : 'unverified';
  }

  const checkStatus = useEffectEvent(async (signal) => {
    try {
      const result = await api('/stripe/status/' + sessionId, 'GET', undefined, signal);
      return await reconcile(result, signal);
    } catch (error) {
      if (error.status === 401) expire();
      return [403, 404].includes(error.status) ? 'unavailable' : 'unverified';
    }
  });

  useEffect(() => {
    if (!canCheck) return;
    const controller = new AbortController();
    let timer;
    async function poll(index) {
      const result = await checkStatus(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      if (controller.signal.aborted || !result) return;
      if (result === 'pending' && index < retryDelays.length) {
        timer = setTimeout(() => poll(index + 1), retryDelays[index]);
      } else {
        setState(result);
      }
    }
    poll(0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [canCheck, sessionId, attempt]);

  useEffect(() => {
    // A browser Back action can restore the pre-redirect document from memory.
    function restore(event) {
      if (event.persisted) {
        submission.current = null;
        setBusy(false);
      }
    }
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pageshow', restore);
      submission.current?.abort();
    };
  }, []);

  async function submit(close = false) {
    if (submission.current || !stripeEnabled || (!close && belowMinimum)) return;
    const controller = new AbortController();
    submission.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
    setBusy(true);
    let leaving = false;
    try {
      if (close) {
        const result = await api('/stripe/cancel', 'POST', {}, signal);
        const next = await reconcile(result, signal);
        if (next) setState(next === 'expired' ? 'closed' : next);
      } else {
        const payload = { productIds: cart, expectedTotalCents: total, buyerType };
        const { url } = await api('/stripe/checkout', 'POST', payload, signal);
        if (signal.aborted) return;
        window.location.assign(stripeDestination(url));
        leaving = true;
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status === 401) expire();
      else setState(close ? 'closeFailed' : error.status === 409 ? 'conflict' : 'startFailed');
    } finally {
      if (!leaving) {
        submission.current = null;
        setBusy(false);
      }
    }
  }

  const closeButton = (
    <button type="button" className="btn secondary" disabled={busy} onClick={() => submit(true)}>
      {t('Close open checkout', 'Đóng phiên thanh toán đang mở')}
    </button>
  );

  if (['ready', 'startFailed', 'conflict'].includes(state)) {
    return (
      <form
        className="stripe-payment"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={busy}>
          <legend>{t('Buying as', 'Loại người mua')}</legend>
          <div className="buyer-options">
            {['individual', 'business'].map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="buyerType"
                  value={type}
                  checked={buyerType === type}
                  onChange={() => setBuyerType(type)}
                />
                {type === 'individual' ? t('Personal', 'Cá nhân') : t('Business', 'Doanh nghiệp')}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="muted" aria-live="polite">
          <strong>{t('Stripe test mode.', 'Chế độ thử nghiệm Stripe.')}</strong>{' '}
          {buyerType === 'business' &&
            t(
              'Enter sample company billing details on Stripe. ',
              'Nhập thông tin thanh toán mẫu của doanh nghiệp trên Stripe. ',
            )}
          {t(
            'Use test details only. No real charges or game licenses.',
            'Chỉ sử dụng dữ liệu mẫu. Không thu tiền hoặc cấp bản quyền trò chơi.',
          )}
        </p>
        {state !== 'ready' && (
          <p role="alert" className="form-error">
            {message(state, t)}
          </p>
        )}
        {belowMinimum && (
          <p className="form-error" role="status">
            {t(
              'Add at least $0.50 in games to use Stripe.',
              'Tổng giỏ hàng phải từ 0,50 USD để dùng Stripe.',
            )}
          </p>
        )}
        <button className="btn primary" disabled={busy || belowMinimum}>
          {busy ? t('Please wait…', 'Đang xử lý…') : t('Continue to Stripe', 'Tiếp tục với Stripe')}
          <ExternalLink size={16} />
        </button>
        {state !== 'ready' && closeButton}
        {state === 'conflict' && (
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => window.location.reload()}
          >
            {t('Refresh cart', 'Tải lại giỏ hàng')}
          </button>
        )}
      </form>
    );
  }

  return (
    <section className="stripe-result" aria-busy={busy}>
      <p role="status">{message(state, t)}</p>
      <div className="stripe-actions">
        {canCheck && ['pending', 'unverified'].includes(state) && (
          <button
            className="btn primary"
            onClick={() => {
              setState('checking');
              setAttempt((value) => value + 1);
            }}
          >
            <RefreshCw size={16} />
            {t('Check again', 'Kiểm tra lại')}
          </button>
        )}
        {['cancelled', 'closeFailed'].includes(state) && closeButton}
        {['expired', 'closed', 'cancelled', 'unavailable'].includes(state) && (
          <Link className="btn primary" replace to={cart.length ? '/cart/payment' : '/cart'}>
            {cart.length ? t('Review order', 'Kiểm tra đơn hàng') : t('View cart', 'Xem giỏ hàng')}
          </Link>
        )}
        <Link className="btn ghost" to="/user" reloadDocument>
          {t('My library', 'Thư viện của tôi')}
        </Link>
      </div>
    </section>
  );
}
