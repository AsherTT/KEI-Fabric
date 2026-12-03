import { lazy, Suspense } from 'react'
import { Link, Route, Routes } from 'react-router'

const Home = lazy(() => import('../features/home/Home'))
const Portal = lazy(() => import('../features/portal/Portal'))
const AuthPage = lazy(() => import('../features/auth/AuthPage'))

export function App() {
  return (
    <Suspense fallback={<main className="loading" role="status">正在打开页面…</main>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<AuthPage />} />
        <Route path="/portal/*" element={<Portal />} />
        <Route path="*" element={
          <main className="loading">
            <h1>页面不存在</h1>
            <Link to="/portal">返回工作台</Link>
          </main>
        } />
      </Routes>
    </Suspense>
  )
}
