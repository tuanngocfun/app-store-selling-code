import { lazy, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import { Header, Footer, Home, Browse, Detail } from './store/index.jsx';
import { StoreProvider, useStore } from './state.jsx';
import { Auth, Account, Cart, Wishlist, Receipt } from './Account.jsx';
import './account.css';

const Admin = lazy(() => import('./Admin.jsx'));

function Gate({ admin = false, children }) {
  const { user } = useStore();
  const { pathname, search } = useLocation();
  if (!user) return <Navigate replace to="/user/signin" state={{ from: pathname + search }} />;
  if (admin && !user.isAdmin) return <Navigate replace to="/user" />;
  return children;
}

function Info() {
  const { t, stripeEnabled } = useStore();
  const { pathname } = useLocation();
  const game = pathname.match(/^\/(\d+)-buy-/);
  if (game) return <Navigate replace to={'/game/' + game[1]} />;
  const [heading, sections] = {
    '/faq': [
      t('Frequently asked questions', 'Câu hỏi thường gặp'),
      [
        [
          t('Can I activate a game?', 'Tôi có thể kích hoạt trò chơi không?'),
          t(
            'No. This student storefront simulates checkout. Each demo code is a sample and has no cash value.',
            'Không. Cửa hàng sinh viên này mô phỏng quy trình thanh toán. Mã thử nghiệm không có giá trị tiền mặt.',
          ),
        ],
        [
          t('Where are my orders?', 'Đơn hàng của tôi ở đâu?'),
          t(
            'Sign in and open My library. Choose an order to see its receipt and demo codes.',
            'Đăng nhập và mở Thư viện của tôi. Chọn đơn hàng để xem biên nhận và mã mô phỏng.',
          ),
        ],
        [
          t('How do I save a game?', 'Cách lưu trò chơi?'),
          t(
            'Select the heart on a game. Sign in when prompted to sync your wishlist with your account.',
            'Nhấn biểu tượng trái tim và đăng nhập khi được yêu cầu để đồng bộ danh sách yêu thích.',
          ),
        ],
      ],
    ],
    '/privacy-policy': [
      t('Privacy', 'Quyền riêng tư'),
      [
        [
          t('Account data', 'Dữ liệu tài khoản'),
          t(
            'This demo stores your display name, email, password hash, wishlist and order history. Use test information and a unique password. No card data is collected.',
            'Bản thử nghiệm lưu tên hiển thị, email, mật khẩu đã băm, danh sách yêu thích và lịch sử đơn hàng. Hãy dùng dữ liệu thử nghiệm và mật khẩu riêng. Chúng tôi không thu thập thông tin thẻ.',
          ),
        ],
        ...(stripeEnabled
          ? [
              [
                t('Stripe sandbox', 'Môi trường thử nghiệm Stripe'),
                t(
                  'If you choose Stripe, we send game titles, prices, buyer type and a checkout reference to Stripe. Stripe collects test billing and card details on its own page. Use sample information only. The store saves the checkout reference, Stripe session ID, order details and payment status.',
                  'Nếu bạn chọn Stripe, cửa hàng gửi tên trò chơi, giá, loại người mua và mã tham chiếu cho Stripe. Stripe nhận thông tin thanh toán và thẻ thử nghiệm trên trang của họ. Chỉ dùng dữ liệu mẫu. Cửa hàng lưu mã tham chiếu, mã phiên Stripe, thông tin đơn hàng và trạng thái thanh toán.',
                ),
              ],
            ]
          : []),
        [
          t('On your device', 'Trên thiết bị'),
          t(
            'A session cookie keeps you signed in for up to seven days. This browser remembers your cart, language and four recently viewed games. You can clear your history on the home page. Sign out on shared devices.',
            'Cookie phiên giữ đăng nhập tối đa bảy ngày. Trình duyệt lưu giỏ hàng, ngôn ngữ và bốn trò chơi đã xem gần đây. Bạn có thể xóa lịch sử trên trang chủ. Hãy đăng xuất khi dùng chung thiết bị.',
          ),
        ],
      ],
    ],
    '/terms-of-use': [
      t('Terms of use', 'Điều khoản sử dụng'),
      [
        [
          t('Student demonstration', 'Dự án sinh viên'),
          t(
            'Use this site for learning and testing. Prices are examples in USD. Demo orders grant no ownership, downloads or licenses.',
            'Trang này phục vụ học tập và thử nghiệm. Giá minh họa bằng USD. Đơn hàng mô phỏng không cấp quyền sở hữu, tải xuống hoặc giấy phép.',
          ),
        ],
        [
          t('Game content', 'Nội dung trò chơi'),
          t(
            'Game names and artwork belong to their respective owners. The storefront is an independent student project.',
            'Tên và hình ảnh trò chơi thuộc về chủ sở hữu tương ứng. Đây là dự án độc lập của sinh viên.',
          ),
        ],
      ],
    ],
  }[pathname] || [t('Page not found', 'Không tìm thấy trang'), []];
  return (
    <main className="container section info-page">
      <h1 className="page-title">{heading}</h1>
      {sections.map(([title, text]) => (
        <section key={title}>
          <h2>{title}</h2>
          <p className="muted">{text}</p>
        </section>
      ))}
      <Link className="btn secondary" to="/">
        {t('Back to store', 'Về cửa hàng')}
      </Link>
    </main>
  );
}

function App() {
  const { pathname, search } = useLocation();
  const { t, lang } = useStore();
  useEffect(() => {
    window.scrollTo(0, 0);
    const title =
      pathname === '/' ? t('PC games', 'Trò chơi PC') : document.querySelector('main h1')?.textContent;
    document.title = (title ? title + ' · ' : '') + 'Risen Gaming';
  }, [pathname, search, lang]);
  return (
    <>
      <Header />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/search" element={<Browse />} />
        <Route path="/game/:id" element={<Detail />} />
        <Route path="/cart" element={<Cart />} />
        <Route
          path="/cart/payment"
          element={
            <Gate>
              <Cart review />
            </Gate>
          }
        />
        <Route
          path="/order/:id"
          element={
            <Gate>
              <Receipt />
            </Gate>
          }
        />
        <Route path="/user/signin" element={<Auth key="signin" />} />
        <Route path="/user/signup" element={<Auth key="signup" signup />} />
        <Route
          path="/user"
          element={
            <Gate>
              <Account />
            </Gate>
          }
        />
        <Route
          path="/wishlist"
          element={
            <Gate>
              <Wishlist />
            </Gate>
          }
        />
        <Route path="/admin/signin" element={<Navigate replace to="/admin" />} />
        <Route
          path="/admin"
          element={
            <Gate admin>
              <Suspense fallback={<main>{t('Loading…', 'Đang tải…')}</main>}>
                <Admin />
              </Suspense>
            </Gate>
          }
        />
        <Route path="*" element={<Info />} />
      </Routes>
      <Footer />
    </>
  );
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <StoreProvider>
      <App />
    </StoreProvider>
  </BrowserRouter>,
);
