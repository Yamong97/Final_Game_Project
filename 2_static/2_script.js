
let GAME_ID = null;
let places = [];
let events = {};
let game = null;


let visited = new Set();


const startBtn = document.getElementById('start-btn');
const continueBtn = document.getElementById('continue-btn');
const tradeBtn = document.getElementById('trade-btn');
const restartBtn = document.getElementById('restart-btn');

const boardEl = document.getElementById('board');
const moneyEl = document.getElementById('money');
const energyEl = document.getElementById('energy');
const locationEl = document.getElementById('location');


async function api(path, method="GET", body=null) {
  const opt = { method, headers:{} };
  if (body) {
    opt.headers["Content-Type"] = "application/json";
    opt.body = JSON.stringify(body);
  }
  const res = await fetch(path, opt);
  if (!res.ok) throw await res.json();
  return res.json();
}


function showModal(html, opts={ ok:"OK", cancel:null, onOk:null, onCancel:null }) {
  const modal = document.getElementById("modal");
  const card = document.getElementById("modal-card");
  card.innerHTML = html;

  const row = document.createElement("div");
  row.className = "row";

  if (opts.cancel) {
    const cancelButton = document.createElement("button");
    cancelButton.className = "btn btn-ghost";
    cancelButton.textContent = opts.cancel;

    cancelButton.addEventListener("click", () => {
      modal.style.display = "none";
      if (opts.onCancel) opts.onCancel();
    });
    row.appendChild(cancelButton);
  }

  if (opts.ok) {
    const okButton = document.createElement("button");
    okButton.className = "btn btn-primary";
    okButton.textContent = opts.ok;
    okButton.addEventListener ('click', () => {
      modal.style.display = "none";
      if (opts.onOk) opts.onOk();
    });
    row.appendChild(okButton);
  }

  card.appendChild(row);
  modal.style.display = "flex";
}



async function refreshState() {
  const res = await api(`/api/state/${GAME_ID}`);

  game = res.game;
  places = res.places;


  events = {};
  res.events.forEach(ev => events[ev.place_id] = ev);


  visited.add(game.current_place);

  renderBoard();
  updateStatus();
}



function renderBoard() {
    boardEl.innerHTML = "";

    const currentPlace = places.find(p => p.id === game.current_place);

    places.forEach(place => {
        const cell = document.createElement("div");
        cell.className = "cell";


        if (place.id === game.current_place) {
            cell.classList.add("current");
        }

        if (visited.has(place.id)) {
            cell.classList.add("visited");
        }

        const img = document.createElement("img");
        img.className = "place-image";

        let imgName = place.name.replace(/\s+/g, "_") + ".jpg";
        img.src = `/2_static/2_images/${imgName}`;
        cell.appendChild(img);


        const title = document.createElement("div");
        title.className = "name";
        title.textContent = place.name;
        cell.appendChild(title);


        const dist = Math.hypot(
            place.x_coord - currentPlace.x_coord,
            place.y_coord - currentPlace.y_coord
        );

        if (dist > game.energy) {
            cell.classList.add("locked");
        }

        cell.addEventListener("click", () => onCellClick(place.id, dist));
        boardEl.appendChild(cell);
    });

    let minDistance = Infinity;

    places.forEach(p => {
        if (p.id !== game.current_place) {
            const d = Math.hypot(
                p.x_coord - currentPlace.x_coord,
                p.y_coord - currentPlace.y_coord
            );
            if (d < minDistance) minDistance = d;
        }
    });

    if (game.money === 0 && game.energy < minDistance) {
        showModal(
            `<p>You have consumed all the resources and still far from home. You lose!</p>`,
            {
                ok: "OK",
                cancel: null,
                onOk: () => window.location.reload()
            }
        );
        return;
    }
}


function updateStatus() {
  moneyEl.textContent = `Money: $${game.money}`;
  energyEl.textContent = `Energy: ${game.energy.toFixed(1)}`;
  locationEl.textContent =
    "Location: " + places.find(p => p.id === game.current_place).name;
}


async function onCellClick(placeId, dist) {
  if (placeId === game.current_place) return;
  if (dist > game.energy) {
    showModal(`<p>Not enough energy! Need ${dist.toFixed(1)}</p>`);
    return;
  }

  showModal(
    `<p>Move to <strong>${places.find(p => p.id === placeId).name}</strong>?<br>Cost: ${dist.toFixed(1)} energy</p>`,
    {
      ok: "Move",
      cancel: "Cancel",
      onOk: async () => {
        try {
          const res = await api("/api/move", "POST", {
            game_id: GAME_ID,
            place_id: placeId
          });

          game = res.game;

          visited.add(placeId);

          if (res.messages && res.messages.length > 0) {
            for (const m of res.messages) {
              await new Promise(resolve => {
                showModal(`<p>${m.text}</p>`, { ok: "OK", onOk: resolve });
              });
            }
          }

          if (res.win) {
    showModal(
      `
        <div style="text-align:center;">
            <img src="/2_static/2_images/win.jpg" 
                 style="width:90%; border-radius:12px; margin-bottom:16px;">
            
            <p>You found the hidden key and returned home safely.</p>
        </div>
      `,
      {
        ok: "Restart",
        cancel: "Quit",
        onOk: () => location.reload(),
        onCancel: () => window.close()
      }
    );
    return;
}


          if (res.lose) {
            showModal(
              `<h3>😵 Game Over</h3><p>You ran out of energy.</p>`,
              {
                ok: "Restart",
                cancel: "Quit",
                onOk: () => location.reload(),
                onCancel: () => location.reload()
              }
            );
            return;
          }

          await refreshState();
        } catch (err) {
          showModal(`<p>Error: ${err.error || "Unknown error"}</p>`);
        }
      }
    }
  );
}


function tradeEnergy() {
  showModal(
    `<p>Trade money for energy<br>1$ = 2 Energy</p>
     <input id="trade-input" type="number" min="1" style="padding:8px;border-radius:6px;width:80px;">`,
    {
      ok: "Buy",
      cancel: "Cancel",
      onOk: async () => {
        const amt = parseInt(document.getElementById("trade-input").value);
        if (!amt || amt < 1) {
          showModal(`<p>Please enter a valid number.</p>`);
          return;
        }

        try {
          const res = await api("/api/trade", "POST", {
            game_id: GAME_ID,
            amount: amt
          });
          game = res.game;
          await refreshState();
        } catch (err) {
          showModal(`<p>${err.error}</p>`);
        }
      }
    }
  );
}


async function startGame() {
  const name = document.getElementById("player-name").value.trim();
  if (!name) {
    alert("Please enter your name");
    return;
  }

  const res = await api("/api/new_game", "POST", {
    player_name: name
  });

  GAME_ID = res.game.id;
  game = res.game;
  places = res.places;

  visited.add(game.current_place);   // ⭐ mark home as visited

  document.getElementById("start-screen").style.display = "none";
  document.getElementById("rules-screen").style.display = "block";
}


continueBtn.addEventListener("click", async () => {
  document.getElementById("rules-screen").style.display = "none";
  document.getElementById("game-screen").style.display = "block";
  await refreshState();
});


startBtn.addEventListener("click", startGame);
tradeBtn.addEventListener("click", tradeEnergy);
restartBtn.addEventListener("click", () => location.reload());