import { useState, useEffect, useRef, useCallback } from 'react';

const DB_COLORS = {
  db_alpha: 'text-emerald-400',
  db_beta: 'text-cyan-400',
  db_gamma: 'text-violet-400',
};

export default function App() {
  const [apiBase, setApiBase] = useState('http://localhost:8080');
  const [stats, setStats] = useState({
    dbConnected: false,
    totalCount: 0,
    instance: '—',
    databases: [
      { name: 'db_alpha', count: 0 },
      { name: 'db_beta', count: 0 },
      { name: 'db_gamma', count: 0 },
    ],
  });
  const [offline, setOffline] = useState(false);
  const [burstRunning, setBurstRunning] = useState(false);
  const [rps, setRps] = useState(0);
  const [peakRps, setPeakRps] = useState(0);
  const [activeWorkers, setActiveWorkers] = useState(0);
  const [errors, setErrors] = useState(0);
  const [targetHr, setTargetHr] = useState(10000000);
  const [workers, setWorkers] = useState(64);

  const burstRef = useRef(false);
  const completedRef = useRef(0);
  const errorRef = useRef(0);
  const activeWorkersRef = useRef(0);
  const maxWorkersRef = useRef(64);

  const base = apiBase.replace(/\/+$/, '');

  const refreshStats = useCallback(async () => {
    try {
      const res = await fetch(`${base}/api/stats`);
      const data = await res.json();
      setStats(data);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [base]);

  const spawnWorker = useCallback(() => {
    activeWorkersRef.current += 1;
    setActiveWorkers(activeWorkersRef.current);
    (async () => {
      while (burstRef.current) {
        try {
          const res = await fetch(`${base}/api/hit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"type":"burst"}',
          });
          if (res.ok) completedRef.current++;
          else errorRef.current++;
        } catch {
          errorRef.current++;
        }
      }
    })();
  }, [base]);

  useEffect(() => {
    refreshStats();
    const id = setInterval(() => {
      if (burstRef.current) {
        const currentRps = completedRef.current;
        completedRef.current = 0;
        setRps(currentRps);
        setPeakRps((prev) => Math.max(prev, currentRps));
        setErrors(errorRef.current);

        // Ramp up: add 4 more concurrent workers each second until maxWorkers
        if (activeWorkersRef.current < maxWorkersRef.current) {
          const toAdd = Math.min(4, maxWorkersRef.current - activeWorkersRef.current);
          for (let i = 0; i < toAdd; i++) spawnWorker();
        }
      }
      refreshStats();
    }, 1000);
    return () => clearInterval(id);
  }, [refreshStats, spawnWorker]);

  const sendSingleHit = async () => {
    const res = await fetch(`${base}/api/hit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'manual' }),
    });
    const data = await res.json();
    setStats((prev) => ({ ...prev, instance: `${data.instance} (${data.db})` }));
    refreshStats();
  };

  const resetDbs = async () => {
    await fetch(`${base}/api/reset`, { method: 'DELETE' });
    refreshStats();
  };

  const toggleBurst = () => {
    const next = !burstRunning;
    burstRef.current = next;
    setBurstRunning(next);
    if (next) {
      completedRef.current = 0;
      errorRef.current = 0;
      activeWorkersRef.current = 0;
      maxWorkersRef.current = workers;
      setRps(0);
      setPeakRps(0);
      setErrors(0);
      setActiveWorkers(0);
      for (let i = 0; i < Math.min(4, workers); i++) spawnWorker();
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">MERN + Vite Cluster Dashboard</h1>
          <p className="text-sm text-slate-400">
            Vite React + Express MVC + 3 PM2 Instances + 1 Nginx Load Balancer + 3 MongoDB Databases
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-400">API Base:</label>
          <input
            type="text"
            value={apiBase}
            onChange={(e) => setApiBase(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-sm text-emerald-400 w-48 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <div className="text-xs text-slate-400 uppercase">Target Goal</div>
            <select
              value={targetHr}
              onChange={(e) => setTargetHr(Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-emerald-400"
            >
              <option value={1000000}>1M / hr</option>
              <option value={10000000}>10M / hr</option>
            </select>
          </div>
          <div className="text-2xl font-bold text-white mt-1">
            {targetHr.toLocaleString()} <span className="text-sm font-normal text-slate-400">req/hr</span>
          </div>
          <div className="text-xs text-emerald-400 mt-1">
            &approx; {Math.round(targetHr / 3600).toLocaleString()} req/sec
            {rps * 3600 >= targetHr && ' (PASSED)'}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400 uppercase">Live Throughput</div>
          <div className="text-2xl font-bold text-cyan-400 mt-1">
            {rps.toLocaleString()} <span className="text-sm font-normal text-slate-400">req/s</span>
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Peak: {peakRps.toLocaleString()} req/s ({(peakRps * 3600).toLocaleString()} /hr)
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400 uppercase">Total DB Records</div>
          <div className="text-2xl font-bold text-violet-400 mt-1">
            {(stats.totalCount || 0).toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 mt-1">Served by: {stats.instance || '—'}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400 uppercase">MongoDB Status</div>
          <div className={`text-2xl font-bold mt-1 ${offline || !stats.dbConnected ? 'text-rose-400' : 'text-emerald-400'}`}>
            {offline ? 'Offline' : stats.dbConnected ? 'Connected' : 'Disconnected'}
          </div>
          <div className="text-xs text-slate-400 mt-1">mongodb://localhost:27017</div>
        </div>
      </div>

      <section className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">3 MongoDB Databases</h2>
          <button onClick={refreshStats} className="text-xs bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-lg text-slate-200">
            Refresh Stats
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {(stats.databases || []).map((db) => (
            <div key={db.name} className="bg-slate-950 border border-slate-800 rounded-lg p-4">
              <div className={`text-sm font-medium ${DB_COLORS[db.name] || 'text-slate-300'}`}>{db.name}</div>
              <div className="text-2xl font-bold mt-1">{(db.count || 0).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-lg font-semibold text-white">Load Generator (Vite React Burst Test)</h2>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={sendSingleHit} className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg text-sm font-medium">
            Send 1 Write (/api/hit)
          </button>
          <button
            onClick={toggleBurst}
            className={`${burstRunning ? 'bg-amber-600 hover:bg-amber-500' : 'bg-cyan-600 hover:bg-cyan-500'} text-white px-5 py-2.5 rounded-lg text-sm font-semibold shadow-lg`}
          >
            {burstRunning ? 'Stop Stress Test' : 'Start Ramp-Up Test'}
          </button>
          {burstRunning && (
            <button
              onClick={() => { for (let i = 0; i < 10; i++) spawnWorker(); }}
              className="bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-2.5 rounded-lg text-sm font-medium"
            >
              +10 Workers
            </button>
          )}
          <select
            value={workers}
            onChange={(e) => setWorkers(Number(e.target.value))}
            disabled={burstRunning}
            className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200"
          >
            <option value={16}>Max 16 workers</option>
            <option value={32}>Max 32 workers</option>
            <option value={64}>Max 64 workers</option>
            <option value={128}>Max 128 workers</option>
          </select>
          <span className="text-xs text-slate-400">
            Active: <strong className="text-cyan-400">{activeWorkers}</strong> | Errors: <strong className={errors ? 'text-rose-400' : 'text-emerald-400'}>{errors}</strong>
          </span>
          <button onClick={resetDbs} className="bg-rose-600/80 hover:bg-rose-500 text-white px-4 py-2 rounded-lg text-sm font-medium">
            Reset All 3 DBs
          </button>
        </div>
      </section>
    </div>
  );
}
