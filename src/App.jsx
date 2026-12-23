import { useEffect, useState } from 'react'
import './App.css'
import MainPage from './pages/MainPage'
import AdminPage from './pages/AdminPage'
import ManagerPage from './pages/ManagerPage'

function App() {
  const getPage = () => window.location.hash.replace('#/', '') || 'kiosk'
  const [page, setPage] = useState(getPage())

  useEffect(() => {
    const handleHashChange = () => setPage(getPage())
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  const navigate = (nextPage) => {
    window.location.hash = `/${nextPage}`
  }

  if (page === 'admin') return <AdminPage onNavigate={navigate} />
  if (page === 'manager') return <ManagerPage onNavigate={navigate} />
  return <MainPage onNavigate={navigate} />
}

export default App
