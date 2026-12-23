import { useState } from 'react'

const ATTENDANCE_KEY = 'cyblogger-attendance'

const sampleRecords = [
  { id: '1', employeeId: 'EMP001', name: 'Alex Johnson', department: 'Engineering', type: 'Entry', timestamp: new Date().toISOString(), source: 'NFC' },
  { id: '2', employeeId: 'EMP002', name: 'Priya Sharma', department: 'Operations', type: 'Entry', timestamp: new Date(Date.now() - 3600000).toISOString(), source: 'Fingerprint' },
  { id: '3', employeeId: 'EMP001', name: 'Alex Johnson', department: 'Engineering', type: 'Exit', timestamp: new Date(Date.now() - 28800000).toISOString(), source: 'NFC' },
]

function ManagerPage({ onNavigate }) {
  const [search, setSearch] = useState('')
  const [department, setDepartment] = useState('All')

  let records = sampleRecords
  try {
    const stored = JSON.parse(localStorage.getItem(ATTENDANCE_KEY) || '[]')
    records = [...stored, ...sampleRecords]
  } catch {
    records = sampleRecords
  }

  const departments = ['All', ...new Set(records.map((record) => record.department).filter(Boolean))]
  const filtered = records.filter((record) => {
    const matchesSearch = `${record.name} ${record.employeeId}`
      .toLowerCase()
      .includes(search.toLowerCase())
    const matchesDepartment = department === 'All' || record.department === department
    return matchesSearch && matchesDepartment
  })

  const exportCsv = () => {
    const header = ['Employee ID', 'Name', 'Department', 'Type', 'Timestamp', 'Source']
    const rows = filtered.map((record) => [
      record.employeeId,
      record.name,
      record.department,
      record.type,
      record.timestamp,
      record.source,
    ])
    const csv = [header, ...rows]
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))
      .join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'cyblogger-attendance.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div>
          <div className="brand">CybLogger</div>
          <nav className="nav-list" aria-label="Primary navigation">
            <button className="nav-button" onClick={() => onNavigate('kiosk')}>Kiosk</button>
            <button className="nav-button" onClick={() => onNavigate('admin')}>Admin</button>
            <button className="nav-button active" onClick={() => onNavigate('manager')}>Manager</button>
          </nav>
        </div>
        <div className="role-label">Manager</div>
      </aside>

      <main className="main-content">
        <header className="page-header">
          <div>
            <p className="eyebrow">Attendance overview</p>
            <h1>Manager Dashboard</h1>
          </div>
          <button className="secondary-button" onClick={exportCsv}>Export CSV</button>
        </header>

        <section className="metrics">
          <div className="metric-card">
            <span>Records</span>
            <strong>{records.length}</strong>
          </div>
          <div className="metric-card">
            <span>Employees</span>
            <strong>{new Set(records.map((record) => record.employeeId)).size}</strong>
          </div>
          <div className="metric-card">
            <span>Departments</span>
            <strong>{departments.length - 1}</strong>
          </div>
        </section>

        <section className="panel">
          <div className="toolbar">
            <input
              className="search-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search employee or ID"
            />
            <select value={department} onChange={(event) => setDepartment(event.target.value)}>
              {departments.map((item) => <option key={item}>{item}</option>)}
            </select>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Type</th>
                  <th>Timestamp</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <strong>{record.name}</strong>
                      <span className="table-secondary">{record.employeeId}</span>
                    </td>
                    <td>{record.department || '-'}</td>
                    <td>
                      <span className={`status ${record.type.toLowerCase()}`}>{record.type}</span>
                    </td>
                    <td>{new Date(record.timestamp).toLocaleString()}</td>
                    <td>{record.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <p className="empty-state">No attendance records match this view.</p>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}

export default ManagerPage
