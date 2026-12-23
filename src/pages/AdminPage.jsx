import { useEffect, useState } from 'react'
import defaultEmployees from '../testdb/employee.json'

const SETTINGS_KEY = 'cyblogger-settings'
const EMPLOYEES_KEY = 'cyblogger-employees'

function readJson(key, fallback) {
  try {
    const value = localStorage.getItem(key)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

function AdminPage({ onNavigate }) {
  const [employees, setEmployees] = useState(() =>
    readJson(EMPLOYEES_KEY, defaultEmployees),
  )
  const [settings, setSettings] = useState(() =>
    readJson(SETTINGS_KEY, {
      organization: 'CybLogger',
      location: 'Main Entrance',
      displaySeconds: 6,
      requireActive: true,
    }),
  )
  const [form, setForm] = useState({
    id: '',
    name: '',
    department: '',
    cardUid: '',
    active: true,
  })
  const [notice, setNotice] = useState('')

  useEffect(() => {
    localStorage.setItem(EMPLOYEES_KEY, JSON.stringify(employees))
  }, [employees])

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  }, [settings])

  const addEmployee = (event) => {
    event.preventDefault()

    const employee = {
      id: form.id.trim().toUpperCase(),
      name: form.name.trim(),
      department: form.department.trim(),
      cardUid: form.cardUid.trim(),
      active: form.active,
    }

    if (!employee.id || !employee.name) {
      setNotice('Employee ID and name are required.')
      return
    }

    setEmployees((current) => [
      ...current.filter((item) => item.id !== employee.id),
      employee,
    ])
    setForm({ id: '', name: '', department: '', cardUid: '', active: true })
    setNotice(`Saved ${employee.name}.`)
  }

  const removeEmployee = (employeeId) => {
    setEmployees((current) => current.filter((item) => item.id !== employeeId))
    setNotice(`Removed employee ${employeeId}.`)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div>
          <div className="brand">CybLogger</div>
          <nav className="nav-list" aria-label="Primary navigation">
            <button className="nav-button" onClick={() => onNavigate('kiosk')}>Kiosk</button>
            <button className="nav-button active" onClick={() => onNavigate('admin')}>Admin</button>
            <button className="nav-button" onClick={() => onNavigate('manager')}>Manager</button>
          </nav>
        </div>
        <div className="role-label">Administrator</div>
      </aside>

      <main className="main-content">
        <header className="page-header">
          <div>
            <p className="eyebrow">System setup</p>
            <h1>Admin Console</h1>
          </div>
        </header>

        <section className="panel">
          <h2>Organization settings</h2>
          <div className="form-grid">
            <label>
              Organization name
              <input
                value={settings.organization}
                onChange={(event) => setSettings({ ...settings, organization: event.target.value })}
              />
            </label>
            <label>
              Attendance location
              <input
                value={settings.location}
                onChange={(event) => setSettings({ ...settings, location: event.target.value })}
              />
            </label>
            <label>
              Result display time (seconds)
              <input
                type="number"
                min="2"
                max="30"
                value={settings.displaySeconds}
                onChange={(event) =>
                  setSettings({ ...settings, displaySeconds: Number(event.target.value) })
                }
              />
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={settings.requireActive}
                onChange={(event) =>
                  setSettings({ ...settings, requireActive: event.target.checked })
                }
              />
              Reject inactive employees
            </label>
          </div>
        </section>

        <section className="panel">
          <h2>Employees</h2>
          <form className="form-grid" onSubmit={addEmployee}>
            <label>
              Employee ID
              <input
                value={form.id}
                onChange={(event) => setForm({ ...form, id: event.target.value })}
                placeholder="EMP004"
              />
            </label>
            <label>
              Name
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Employee name"
              />
            </label>
            <label>
              Department
              <input
                value={form.department}
                onChange={(event) => setForm({ ...form, department: event.target.value })}
                placeholder="Operations"
              />
            </label>
            <label>
              Card / NFC UID
              <input
                value={form.cardUid}
                onChange={(event) => setForm({ ...form, cardUid: event.target.value })}
                placeholder="0123456789"
              />
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(event) => setForm({ ...form, active: event.target.checked })}
              />
              Active
            </label>
            <button className="primary-button" type="submit">Save employee</button>
          </form>
          {notice && <p className="notice" role="status">{notice}</p>}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Name</th>
                  <th>Department</th>
                  <th>Card UID</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {employees.map((employee) => (
                  <tr key={employee.id}>
                    <td>{employee.id}</td>
                    <td>{employee.name}</td>
                    <td>{employee.department || '-'}</td>
                    <td>{employee.cardUid || '-'}</td>
                    <td>
                      <span className={employee.active ? 'status active' : 'status inactive'}>
                        {employee.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <button
                        className="danger-button"
                        onClick={() => removeEmployee(employee.id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  )
}

export default AdminPage
