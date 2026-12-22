import { useEffect, useState } from "react";
import "./App.css";

const API_URL =
  window.__BETESP_CONFIG__?.API_URL ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:8080";
  
const RESULT_TYPES = {
  HOME_WIN: "1",
  DRAW: "X",
  AWAY_WIN: "2",
};

const RESULT_CODES = {
  "1": "HOME_WIN",
  X: "DRAW",
  "2": "AWAY_WIN",
};

function extractArray(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.content)) return data.content;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

function App() {
  const [activePage, setActivePage] = useState("matches");
  const [selectedBets, setSelectedBets] = useState([]);
  const [amount, setAmount] = useState("10");
  const [matches, setMatches] = useState([]);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [token, setToken] = useState(
    localStorage.getItem("betesp_token") || ""
  );
  const [isRegister, setIsRegister] = useState(false);
  const [balance, setBalance] = useState(null);

  const [movementAmount, setMovementAmount] = useState("");
  const [transactions, setTransactions] = useState([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [loadingTransactions, setLoadingTransactions] = useState(false);
  const [myBets, setMyBets] = useState([]);
  const [betsLoading, setBetsLoading] = useState(false);
  const [betsError, setBetsError] = useState("");
  const [matchFilter, setMatchFilter] = useState("available");

  const isLoggedIn = Boolean(token);

  async function apiRequest(path, options = {}) {
    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.message ||
        data.mensaje ||
        data.error ||
        `Error HTTP ${response.status}`
      );
    }

    return data;
  }

  useEffect(() => {
    if (token) {
      loadBalance();
      loadMatches();
    }
  }, [token]);

  async function handleAuthentication(event) {
    event.preventDefault();
    setMessage("");

    try {
      if (isRegister) {
        await apiRequest("/user/register", {
          method: "POST",
          body: JSON.stringify({ email, username, password }),
        });

        setMessage("Registro completado. Ahora puedes iniciar sesión.");
        setIsRegister(false);
      } else {
        const data = await apiRequest("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });

        if (!data.accessToken) {
          throw new Error("La respuesta no contiene un token.");
        }

        localStorage.setItem("betesp_token", data.accessToken);
        setToken(data.accessToken);
        setMessage("Sesión iniciada correctamente.");
        setActivePage("matches");
      }
    } catch (error) {
      setMessage(`Error de autenticación: ${error.message}`);
    }
  }

  useEffect(() => {
    if (token && activePage === "bets") {
      loadMyBets();
    }
  }, [token, activePage]);

  const loadMyBets = async () => {
  if (!token) return;

  setBetsLoading(true);
  setBetsError("");

  try {
    const data = await apiRequest("/bets/me");

    setMyBets(Array.isArray(data) ? data : []);
  } catch (error) {
    console.error("Error al cargar las apuestas:", error);
    setBetsError("No se pudieron cargar tus apuestas.");
  } finally {
    setBetsLoading(false);
  }
};

  async function loadMatches() {
    setLoadingMatches(true);

    try {
      const response = await apiRequest("/matches");
      const backendMatches = extractArray(response);
      
      const realMatches = await Promise.all(
        backendMatches.map(async (match) => {
          let odds = [];

          try {
            const oddsResponse = await apiRequest(
              `/odds/match/${match.id}`
            );

            odds = extractArray(oddsResponse)
              .filter((odd) => odd.active)
              .map((odd) => ({
                result: RESULT_TYPES[odd.resultType],
                resultType: odd.resultType,
                value: Number(odd.value),
              }))
              .filter((odd) => odd.result && Number.isFinite(odd.value));
          } catch (error) {
            console.error(
              `Error cargando cuotas del partido ${match.id}:`,
              error
            );
          }

          return {
            id: match.id,
            competition: match.competition || "Competición",
            time: match.dateTime
              ? new Date(match.dateTime).toLocaleString("es-ES")
              : "",
            home: match.homeTeam || "Equipo local",
            away: match.awayTeam || "Equipo visitante",
            status: match.status,
            homeScore: match.homeScore,
            awayScore: match.awayScore,
            odds,
          };
        })
      );

      setMatches(realMatches);

      if (realMatches.length === 0) {
        setMessage("No hay partidos disponibles actualmente.");
      }
    } catch (error) {
      console.error("Error cargando partidos:", error);
      setMessage(`No se han podido cargar los partidos: ${error.message}`);
    } finally {
      setLoadingMatches(false);
    }
  }

  async function loadBalance() {
    try {
      const data = await apiRequest("/user/me/balance");
      setBalance(data.balance ?? data);
    } catch (error) {
      setMessage(`No se ha podido consultar el saldo: ${error.message}`);
    }
  }

  async function loadTransactions() {
    setLoadingTransactions(true);

    try {
      const data = await apiRequest("/user/me/transactions");
      setTransactions(extractArray(data));
    } catch (error) {
      setMessage(`No se pudieron consultar las transacciones: ${error.message}`);
    } finally {
      setLoadingTransactions(false);
    }
  }

  async function handleBalanceMovement(operation) {
    const value = Number(movementAmount);

    if (!Number.isFinite(value) || value <= 0) {
      setMessage("Introduce un importe válido mayor que cero.");
      return;
    }

    const endpoint =
      operation === "deposit"
        ? "/user/me/deposit"
        : "/user/me/withdraw";

    try {
      await apiRequest(endpoint, {
        method: "POST",
        body: JSON.stringify({ amount: value }),
      });

      setMovementAmount("");
      await loadBalance();
      await loadTransactions();

      setMessage(
        operation === "deposit"
          ? "Depósito realizado correctamente."
          : "Retirada realizada correctamente."
      );
    } catch (error) {
      setMessage(`No se pudo completar la operación: ${error.message}`);
    }
  }

  function toggleBet(match, odd) {
    setSelectedBets((current) => {
      const exists = current.some(
        (bet) =>
          bet.matchId === match.id &&
          bet.resultType === odd.resultType
      );

      if (exists) {
        return current.filter(
          (bet) =>
            !(bet.matchId === match.id &&
              bet.resultType === odd.resultType)
        );
      }

      return [
        ...current.filter((bet) => bet.matchId !== match.id),
        {
          matchId: match.id,
          home: match.home,
          away: match.away,
          result: odd.result,
          resultType: odd.resultType || RESULT_CODES[odd.result],
          value: odd.value,
        },
      ];
    });
  }

  async function placeBet() {
    if (!isLoggedIn) {
      setActivePage("account");
      setMessage("Inicia sesión para realizar una apuesta.");
      return;
    }

    const stake = Number(amount);

    if (
      selectedBets.length === 0 ||
      !Number.isFinite(stake) ||
      stake <= 0
    ) {
      setMessage("Selecciona una cuota e introduce un importe válido.");
      return;
    }

    try {
      for (const bet of selectedBets) {
        await apiRequest("/bets", {
          method: "POST",
          body: JSON.stringify({
            matchId: bet.matchId,
            resultType: bet.resultType,
            stake,
          }),
        });
      }

      setSelectedBets([]);
      await loadBalance();

      setMessage("Apuesta realizada correctamente.");
    } catch (error) {
      setMessage(`No se ha podido realizar la apuesta: ${error.message}`);
    }
  }

  function logout() {
    localStorage.removeItem("betesp_token");
    setToken("");
    setBalance(null);
    setMatches([]);
    setTransactions([]);
    setSelectedBets([]);
    setActivePage("matches");
    setMessage("Has cerrado sesión.");
  }

  const totalOdds = selectedBets.reduce(
    (total, bet) => total * bet.value,
    1
  );

  const possibleWin = Number(amount || 0) * totalOdds;

  const filteredMatches = matches.filter((match) => {
    const status = String(match.status || "").toUpperCase();

    if (matchFilter === "available") {
      return (
        ["SCHEDULED", "TIMED"].includes(status) &&
        match.odds.length > 0
      );
    }

    if (matchFilter === "finished") {
      return status === "FINISHED";
    }

    return true;
  });

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">B</div>
          <span>
            BET<span className="brand-accent">ESP</span>
          </span>
        </div>

        <div className="sidebar-label">MENÚ PRINCIPAL</div>

        <button
          className={`nav-item ${activePage === "matches" ? "active" : ""}`}
          onClick={() => setActivePage("matches")}
        >
          <span>⚽</span> Partidos
        </button>

        <button
          className={`nav-item ${activePage === "bets" ? "active" : ""}`}
          onClick={() => setActivePage("bets")}
        >
          <span>🎟</span> Mi boleto
        </button>

        <button
          className={`nav-item ${activePage === "account" ? "active" : ""}`}
          onClick={() => setActivePage("account")}
        >
          <span>👤</span> Mi cuenta
        </button>

        <div className="sidebar-bottom">
          <div className="demo-label">ENTORNO DE DESARROLLO</div>
          <p>BETESP · Plataforma de apuestas</p>

          {isLoggedIn && (
            <button className="logout-button" onClick={logout}>
              Cerrar sesión
            </button>
          )}
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <div className="eyebrow">PLATAFORMA DEPORTIVA</div>
            <h1>
              {activePage === "matches" && "Eventos deportivos"}
              {activePage === "bets" && "Mi boleto"}
              {activePage === "account" && "Mi cuenta"}
            </h1>
          </div>

          <div className="topbar-actions">
            <div className="balance-chip">
              <span>Saldo</span>
              <strong>
                {balance === null ? "— €" : `${balance} €`}
              </strong>
            </div>

            {!isLoggedIn && (
              <button
                className="primary-button"
                onClick={() => setActivePage("account")}
              >
                Iniciar sesión
              </button>
            )}
          </div>
        </header>

        {message && (
          <div className="message">
            {message}
            <button onClick={() => setMessage("")}>×</button>
          </div>
        )}

        {activePage === "matches" && (
          <div className="content-grid">
            <section className="matches-section">
              <div className="section-heading">
                <div>
                  <div className="eyebrow">FÚTBOL</div>
                  <h2>Partidos</h2>
                </div>

                <button
                  className="secondary-button"
                  onClick={loadMatches}
                  disabled={loadingMatches}
                >
                  {loadingMatches ? "Cargando..." : "↻ Actualizar"}
                </button>
              </div>

              <div className="match-filters">
                <button
                  className={matchFilter === "available" ? "filter-button active" : "filter-button"}
                  onClick={() => setMatchFilter("available")}
                >
                  Disponibles
                </button>

                <button
                  className={matchFilter === "finished" ? "filter-button active" : "filter-button"}
                  onClick={() => setMatchFilter("finished")}
                >
                  Finalizados
                </button>

                <button
                  className={matchFilter === "all" ? "filter-button active" : "filter-button"}
                  onClick={() => setMatchFilter("all")}
                >
                  Todos
                </button>
              </div>

              {filteredMatches.length === 0 && !loadingMatches && (
                <div className="empty-slip">
                  <strong>
                    {matchFilter === "available"
                      ? "No hay partidos disponibles para apostar"
                      : matchFilter === "finished"
                        ? "Todavía no hay partidos finalizados"
                        : "No hay partidos para mostrar"}
                  </strong>
                  <p>Prueba otra opción o actualiza la lista.</p>
                </div>
              )}

              {filteredMatches.map((match) => (
                <article className="match-card" key={match.id}>
                  <div className="match-meta">
                    <span>{match.competition}</span>
                    <span>{match.time}</span>
                  </div>

                  <div className="teams">
                    <div className="team">
                      <div className="team-badge">
                        {match.home.slice(0, 1)}
                      </div>
                      <strong>{match.home}</strong>
                    </div>

                    <span className="versus">VS</span>

                    <div className="team away-team">
                      <strong>{match.away}</strong>
                      <div className="team-badge">
                        {match.away.slice(0, 1)}
                      </div>
                    </div>
                  </div>

                  {String(match.status).toUpperCase() === "FINISHED" && (
                    <div className="match-result">
                      <span>Resultado final</span>
                      <strong>
                        {match.homeScore ?? "-"} - {match.awayScore ?? "-"}
                      </strong>
                    </div>
                  )}

                  {String(match.status).toUpperCase() !== "FINISHED" && (
                    <div className="odds-grid">
                      {["1", "X", "2"].map((result) => {
                        const odd = match.odds.find(
                          (item) => item.result === result
                        );

                        const selected = selectedBets.some(
                          (bet) =>
                            bet.matchId === match.id &&
                            bet.result === result
                        );

                        return (
                          <button
                            key={result}
                            className={`odd-button ${selected ? "selected" : ""}`}
                            disabled={!odd || !isLoggedIn}
                            title={
                              !isLoggedIn
                                ? "Inicia sesión para seleccionar una cuota"
                                : !odd
                                  ? "Cuota no disponible"
                                  : ""
                            }
                            onClick={() => odd && toggleBet(match, odd)}
                          >
                            <span>{result}</span>
                            <strong>
                              {odd ? odd.value.toFixed(2) : "—"}
                            </strong>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {String(match.status).toUpperCase() !== "FINISHED" &&
                    match.odds.length === 0 && (
                      <p className="muted">
                        No hay cuotas disponibles para este partido.
                      </p>
                  )}
                </article>
              ))}
            </section>

            <aside className="bet-slip">
              <div className="slip-heading">
                <h2>Tu apuesta</h2>
                <span>{selectedBets.length}</span>
              </div>

              {selectedBets.length === 0 ? (
                <div className="empty-slip">
                  <div className="empty-icon">🎟</div>
                  <strong>Tu boleto está vacío</strong>
                  <p>Selecciona una cuota para añadirla a tu apuesta.</p>
                </div>
              ) : (
                <>
                  {selectedBets.map((bet) => (
                    <div className="slip-selection" key={bet.matchId}>
                      <div>
                        <strong>
                          {bet.home} - {bet.away}
                        </strong>
                        <p>Resultado: {bet.result}</p>
                      </div>
                      <strong>{bet.value.toFixed(2)}</strong>
                    </div>
                  ))}

                  <label className="field-label" htmlFor="bet-amount">
                    Importe de la apuesta (€)
                  </label>

                  <input
                    id="bet-amount"
                    className="text-input"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />

                  <div className="slip-total">
                    <span>Cuota total</span>
                    <strong>{totalOdds.toFixed(2)}</strong>
                  </div>

                  <div className="slip-total possible-win">
                    <span>Ganancia potencial</span>
                    <strong>{possibleWin.toFixed(2)} €</strong>
                  </div>

                  <button
                    className="primary-button full-button"
                    onClick={placeBet}
                  >
                    Confirmar apuesta
                  </button>
                </>
              )}
            </aside>
          </div>
        )}

        {activePage === "account" && (
          <section className="account-panel">
            <div className="account-card wide-card">
              <div className="eyebrow">CUENTA BETESP</div>
              <h2>{isLoggedIn ? "Tu cuenta" : isRegister ? "Crear cuenta" : "Bienvenido"}</h2>

              <p className="muted">
                {isLoggedIn
                  ? "Gestiona tu saldo y consulta tus movimientos."
                  : "Accede a tu cuenta para gestionar tus apuestas."}
              </p>

              {isLoggedIn ? (
                <>
                  <div className="account-info">
                    <span>Saldo disponible</span>
                    <strong>
                      {balance === null ? "Cargando..." : `${balance} €`}
                    </strong>
                  </div>

                  <h3>Depositar o retirar</h3>

                  <label className="field-label" htmlFor="movement-amount">
                    Importe (€)
                  </label>

                  <input
                    id="movement-amount"
                    className="text-input"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={movementAmount}
                    onChange={(event) => setMovementAmount(event.target.value)}
                    placeholder="Introduce un importe"
                  />

                  <div className="account-actions">
                    <button
                      className="primary-button"
                      onClick={() => handleBalanceMovement("deposit")}
                    >
                      Depositar
                    </button>

                    <button
                      className="secondary-button"
                      onClick={() => handleBalanceMovement("withdraw")}
                    >
                      Retirar
                    </button>
                  </div>

                  <h3>Historial de transacciones</h3>

                  {transactions.length === 0 ? (
                    <p className="muted">
                      No hay transacciones para mostrar o todavía no se han consultado.
                    </p>
                  ) : (
                    <div className="transactions-list">
                      {transactions.map((transaction) => (
                        <div
                          className="slip-selection"
                          key={transaction.id}
                        >
                          <div>
                            <strong>{transaction.operation}</strong>
                            <p>
                              {transaction.createdAt
                                ? new Date(transaction.createdAt).toLocaleString("es-ES")
                                : "Fecha no disponible"}
                            </p>
                          </div>

                          <div>
                            <strong>{transaction.amount} €</strong>
                            <p>
                              Saldo final: {transaction.finalBlance ?? "—"} €
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    className="secondary-button full-button"
                    onClick={logout}
                  >
                    Cerrar sesión
                  </button>
                </>
              ) : (
                <form onSubmit={handleAuthentication}>
                  <label className="field-label">
                    Correo electrónico
                  </label>

                  <input
                    className="text-input"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />

                  {isRegister && (
                    <>
                      <label className="field-label">
                        Nombre de usuario
                      </label>

                      <input
                        className="text-input"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                        minLength="3"
                        maxLength="50"
                        required
                      />
                    </>
                  )}

                  <label className="field-label">Contraseña</label>

                  <input
                    className="text-input"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />

                  <button
                    className="primary-button full-button"
                    type="submit"
                  >
                    {isRegister ? "Registrarme" : "Iniciar sesión"}
                  </button>

                  <button
                    className="text-button"
                    type="button"
                    onClick={() => setIsRegister(!isRegister)}
                  >
                    {isRegister
                      ? "Ya tengo una cuenta. Iniciar sesión"
                      : "¿No tienes cuenta? Regístrate"}
                  </button>
                </form>
              )}
            </div>
          </section>
        )}

        {activePage === "bets" && (
          <section className="my-bets-page">
            <div className="section-header">
              <div>
                <h2>Mis apuestas</h2>
                <p>Consulta todas las apuestas que has realizado.</p>
              </div>

              <button onClick={loadMyBets} disabled={betsLoading}>
                {betsLoading ? "Actualizando..." : "Actualizar"}
              </button>
            </div>

            {betsLoading && myBets.length === 0 && (
              <p>Cargando tus apuestas...</p>
            )}

            {betsError && (
              <p className="error-message">{betsError}</p>
            )}

            {!betsLoading && !betsError && myBets.length === 0 && (
              <div className="empty-bets">
                <h3>Aún no has realizado apuestas</h3>
                <p>Cuando realices una apuesta aparecerá aquí.</p>
              </div>
            )}

            <div className="my-bets-list">
              {myBets.map((bet) => {
                const match = matches.find(
                  (item) => Number(item.id) === Number(bet.matchId)
                );

                const resultNames = {
                  HOME_WIN: "Victoria local (1)",
                  DRAW: "Empate (X)",
                  AWAY_WIN: "Victoria visitante (2)",
                };

                const statusNames = {
                  PENDING: "Pendiente",
                  WON: "Ganada",
                  LOST: "Perdida",
                  CANCELLED: "Cancelada",
                };

                return (
                  <article className="bet-card" key={bet.id}>
                    <div className="bet-card-header">
                      <span className="bet-id">Apuesta #{bet.id}</span>

                      <span className={`bet-status ${bet.status?.toLowerCase()}`}>
                        {statusNames[bet.status] || bet.status}
                      </span>
                    </div>

                    <h3>
                      {match
                        ? `${match.home} vs ${match.away}`
                        : `Partido #${bet.matchId}`}
                    </h3>

                    <div className="bet-details">
                      <div>
                        <span>Tu pronóstico</span>
                        <strong>
                          {resultNames[bet.resultType] || bet.resultType}
                        </strong>
                      </div>

                      <div>
                        <span>Importe apostado</span>
                        <strong>{Number(bet.stake).toFixed(2)} €</strong>
                      </div>

                      <div>
                        <span>Cuota</span>
                        <strong>{Number(bet.oddsAtPlacement).toFixed(2)}</strong>
                      </div>

                      <div>
                        <span>Retorno potencial</span>
                        <strong>
                          {Number(bet.potentialReturn).toFixed(2)} €
                        </strong>
                      </div>
                    </div>

                    <div className="bet-date">
                      Realizada:{" "}
                      {bet.createdAt
                        ? new Date(bet.createdAt).toLocaleString("es-ES")
                        : "No disponible"}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        <footer className="footer">
          BETESP · Proyecto académico · Entorno de desarrollo
        </footer>
      </main>
    </div>
  );
}

export default App;