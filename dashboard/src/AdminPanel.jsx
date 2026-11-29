import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

function AliasEditor({ device, onSave }) {
  const [value, setValue] = useState((device.meta && device.meta.name) || '');
  useEffect(() => {
    setValue((device.meta && device.meta.name) || '');
  }, [device.id, device.meta]);
  return (
    <div className="row tight">
      <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="alias" />
      <button className="small" onClick={() => onSave(value)}>
        save
      </button>
    </div>
  );
}

export default function AdminPanel({ me, toast }) {
  const [users, setUsers] = useState([]);
  const [devices, setDevices] = useState([]);
  const [info, setInfo] = useState('Loading…');
  const [form, setForm] = useState({ username: '', password: '', displayName: '', role: 'user' });

  const load = useCallback(async () => {
    try {
      const [usersData, devicesData] = await Promise.all([
        api('GET', '/api/admin/users'),
        api('GET', '/api/admin/devices'),
      ]);
      setUsers(usersData.users || []);
      setDevices(devicesData.devices || []);
      setInfo(
        `${(usersData.users || []).length} operator(s), ${(devicesData.devices || []).length} device(s), ${
          (devicesData.devices || []).filter((d) => d.online).length
        } online. Each operator sees only their own devices.`,
      );
    } catch (err) {
      setInfo(`admin load failed: ${err.message}`);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const createUser = async (event) => {
    event.preventDefault();
    try {
      await api('POST', '/api/admin/users', form);
      setForm({ username: '', password: '', displayName: '', role: 'user' });
      toast('User created');
      load();
    } catch (err) {
      toast(err.message);
    }
  };

  const changePassword = async (user) => {
    const value = window.prompt(`New password for @${user.username} (8+ chars)`);
    if (!value) return;
    try {
      await api('POST', `/api/admin/users/${encodeURIComponent(user.id)}/password`, { password: value });
      toast('Password changed');
    } catch (err) {
      toast(err.message);
    }
  };

  const rotateKey = async (user) => {
    if (!window.confirm(`Rotate the enrollment key for @${user.username}?`)) return;
    try {
      await api('POST', `/api/admin/users/${encodeURIComponent(user.id)}/rotate-key`);
      toast('Key rotated');
    } catch (err) {
      toast(err.message);
    }
  };

  const toggleDisabled = async (user) => {
    try {
      await api('PATCH', `/api/admin/users/${encodeURIComponent(user.id)}`, { disabled: !user.disabled });
      load();
    } catch (err) {
      toast(err.message);
    }
  };

  const removeUser = async (user) => {
    if (!window.confirm(`Delete @${user.username}?`)) return;
    try {
      await api('DELETE', `/api/admin/users/${encodeURIComponent(user.id)}`);
      toast('User deleted');
      load();
    } catch (err) {
      toast(err.message);
    }
  };

  const assignOwner = async (device, userId) => {
    try {
      await api('POST', `/api/admin/devices/${encodeURIComponent(device.id)}/owner`, { userId: userId || null });
      toast('Owner updated');
      load();
    } catch (err) {
      toast(err.message);
    }
  };

  const saveAlias = async (device, alias) => {
    try {
      await api('PATCH', `/api/devices/${encodeURIComponent(device.id)}`, { alias });
      toast('Alias saved');
      load();
    } catch (err) {
      toast(err.message);
    }
  };

  const removeDevice = async (device) => {
    const name = (device.meta && device.meta.name) || device.id;
    if (!window.confirm(`Remove device ${name}? Its stored data is deleted.`)) return;
    try {
      await api('DELETE', `/api/admin/devices/${encodeURIComponent(device.id)}`);
      toast('Device removed');
      load();
    } catch (err) {
      toast(err.message);
    }
  };

  return (
    <div className="panel-grid">
      <div className="card">
        <div className="card-head">
          <h2>Create operator</h2>
          <span className="hint">{info}</span>
        </div>
        <form className="row wrap" onSubmit={createUser}>
          <input
            placeholder="username (3-32)"
            value={form.username}
            autoComplete="off"
            onChange={(event) => setForm({ ...form, username: event.target.value })}
          />
          <input
            placeholder="password (8+)"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
          <input
            placeholder="display name (optional)"
            value={form.displayName}
            onChange={(event) => setForm({ ...form, displayName: event.target.value })}
          />
          <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
            <option value="user">user</option>
            <option value="admin">admin</option>
          </select>
          <button className="primary" type="submit">
            Create user
          </button>
          <button type="button" onClick={load}>
            Refresh
          </button>
        </form>
        <p className="hint">
          Each operator gets their own enrollment key. Send them “+ Add device” link from their account; devices connect to that
          account only.
        </p>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Users</h2>
          <span className="hint">{me ? `signed in as @${me.username}` : ''}</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Devices</th>
                <th>Last login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>
                    <strong>{user.displayName || user.username}</strong>
                    <div className="muted">
                      @{user.username}
                      {user.disabled ? ' · disabled' : ''}
                    </div>
                  </td>
                  <td>{user.role}</td>
                  <td>
                    {user.deviceCount || 0} ({user.onlineCount || 0} online)
                  </td>
                  <td>{user.lastLogin ? new Date(user.lastLogin).toLocaleString() : 'never'}</td>
                  <td>
                    <div className="file-actions">
                      <button className="small" onClick={() => changePassword(user)}>
                        password
                      </button>
                      <button className="small" onClick={() => rotateKey(user)}>
                        key
                      </button>
                      <button className="small" onClick={() => toggleDisabled(user)}>
                        {user.disabled ? 'enable' : 'disable'}
                      </button>
                      <button className="small danger" onClick={() => removeUser(user)}>
                        delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {users.length === 0 && <div className="empty">No users.</div>}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>All devices</h2>
          <span className="hint">{devices.length} device(s)</span>
        </div>
        <div className="table-wrap tall">
          <table>
            <thead>
              <tr>
                <th>Device</th>
                <th>Online</th>
                <th>Owner</th>
                <th>Assign owner</th>
                <th>Alias</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {devices.map((device) => (
                <tr key={device.id}>
                  <td>
                    <strong>{(device.meta && device.meta.name) || device.id.slice(0, 12)}</strong>
                    <div className="muted">{device.id}</div>
                  </td>
                  <td className={device.online ? 'ok-text' : 'muted'}>{device.online ? 'online' : 'offline'}</td>
                  <td>{device.owner ? `@${device.owner}` : '(unassigned)'}</td>
                  <td>
                    <select value={device.ownerId || ''} onChange={(event) => assignOwner(device, event.target.value)}>
                      <option value="">(unassigned)</option>
                      {users.map((user) => (
                        <option key={user.id} value={user.id}>
                          @{user.username}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <AliasEditor device={device} onSave={(alias) => saveAlias(device, alias)} />
                  </td>
                  <td>
                    <button className="small danger" onClick={() => removeDevice(device)}>
                      remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {devices.length === 0 && <div className="empty">No devices yet.</div>}
      </div>
    </div>
  );
}
