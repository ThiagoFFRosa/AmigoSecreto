import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router'
import '@fontsource-variable/outfit'
import '@fontsource-variable/space-grotesk'
import './styles.css'
import { ParticipantApp } from './ParticipantApp'

const Ceremony = lazy(() => import('./Ceremony'))
const Organizer = lazy(() => import('./Organizer'))
createRoot(document.getElementById('root')!).render(
  <BrowserRouter><Suspense fallback={<div className="loading">Preparando a surpresa…</div>}>
    <Routes>
      <Route path="/" element={<ParticipantApp />} />
      <Route path="/live" element={<Ceremony />} />
      <Route path="/live/ensaio" element={<Ceremony rehearsal />} />
      <Route path="/organizador" element={<Organizer />} />
    </Routes>
  </Suspense></BrowserRouter>,
)
