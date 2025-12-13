from flask import Flask, request, jsonify, render_template
import math, random
import mysql.connector
app = Flask(__name__, template_folder='2_templates', static_folder='2_static')


DB_CONFIG = {
    'host': '127.0.0.1',
    'port': 3306,
    'user': 'root',
    'password': '27111997',
    'database': 'latest_game',
    'autocommit': True
}

def get_conn():
    return mysql.connector.connect(**DB_CONFIG)


def calculate_distance_coords(x1,y1,x2,y2):
    return math.hypot(x2-x1, y2-y1)

def get_places():
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT * FROM places ORDER BY id")
    rows = cur.fetchall()
    cur.close(); conn.close()
    return rows

def get_game(game_id):
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT * FROM game WHERE id=%s", (game_id,))
    row = cur.fetchone()
    cur.close(); conn.close()
    return row

def update_game(game_id, money, energy, current_place, key_found):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "UPDATE game SET money=%s, energy=%s, current_place=%s, key_found=%s WHERE id=%s",
        (money, energy, current_place, key_found, game_id)
    )
    cur.close(); conn.close()

def create_random_loot(game_id, start_place_id):
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute("DELETE FROM events_location WHERE game_id=%s", (game_id,))
    cur.execute("SELECT id FROM places")
    all_places = [r['id'] for r in cur.fetchall()]
    available = [p for p in all_places if p != start_place_id]
    random.shuffle(available)

    cur.execute("SELECT id, name FROM events")
    events_map = {r['name']: r['id'] for r in cur.fetchall()}

    loot_plan = [
        ("Found $10", 3),
        ("Found $20", 2),
        ("Found Energy Drinks", 2),
        ("Bully steals half your money", 2),
        ("You found the hidden key!", 1),
    ]

    to_insert = []
    for name, cnt in loot_plan:
        for _ in range(cnt):
            place = available.pop()
            event_id = events_map[name]
            to_insert.append((game_id, event_id, place, False))

    cur.executemany(
        "INSERT INTO events_location (game_id, event_id, place_id, resolved) VALUES (%s,%s,%s,%s)",
        to_insert
    )

    cur.close(); conn.close()

def get_events_for_place(game_id, place_id):
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute("""
        SELECT el.id as event_location_id, e.*
        FROM events_location el
        JOIN events e ON el.event_id = e.id
        WHERE el.game_id=%s AND el.place_id=%s AND el.resolved=FALSE
    """, (game_id, place_id))
    rows = cur.fetchall()
    cur.close(); conn.close()
    return rows

def resolve_event_location(event_location_id):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("UPDATE events_location SET resolved=TRUE WHERE id=%s", (event_location_id,))
    cur.close(); conn.close()


@app.route('/')
def index():
    return render_template('2_index.html')

@app.route('/api/new_game', methods=['POST'])
def new_game():
    data = request.json
    name = data.get('player_name', 'Player')

    # create game
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO game (player_name, money, energy, current_place, key_found) VALUES (%s,%s,%s,%s,%s)",
        (name, 20, 20, 1, False)
    )
    game_id = cur.lastrowid
    cur.close(); conn.close()

    create_random_loot(game_id, 1)

    game = get_game(game_id)
    places = get_places()
    return jsonify({"game": game, "places": places})

@app.route('/api/state/<int:game_id>')
def state(game_id):
    game = get_game(game_id)
    places = get_places()

    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute("""
      SELECT el.place_id, e.*
      FROM events_location el
      JOIN events e ON el.event_id = e.id
      WHERE el.game_id=%s AND el.resolved=FALSE
    """, (game_id,))
    event_list = cur.fetchall()
    cur.close(); conn.close()

    return jsonify({"game": game, "places": places, "events": event_list})

@app.route('/api/move', methods=['POST'])
def move():
    data = request.json
    game_id = data['game_id']
    target = data['place_id']

    game = get_game(game_id)
    places = get_places()

    current_place = next(p for p in places if p['id'] == game['current_place'])
    next_place = next(p for p in places if p['id'] == target)

    dist = calculate_distance_coords(
        current_place['x_coord'], current_place['y_coord'],
        next_place['x_coord'], next_place['y_coord']
    )

    if dist > game['energy']:
        return jsonify({"error": "Not enough energy", "required": dist}), 400

    energy = game['energy'] - dist
    money = game['money']
    key_found = bool(game['key_found'])

    update_game(game_id, money, energy, target, key_found)

    messages = []
    events_here = get_events_for_place(game_id, target)

    for ev in events_here:
        if ev['is_bully']:
            lost = money // 2
            money -= lost
            messages.append({"text": f"Bully steals half your money (-${lost})"})
        else:
            if ev['money_change']:
                money += ev['money_change']
                messages.append({"text": f"{ev['name']}: +${ev['money_change']}"})
            if ev['energy_change']:
                energy += ev['energy_change']
                messages.append({"text": f"{ev['name']}: +{ev['energy_change']} energy"})
            if ev['is_key']:
                key_found = True
                messages.append({"text": "You found the hidden key! Return home."})

        resolve_event_location(ev['event_location_id'])

    update_game(game_id, money, energy, target, key_found)
    game = get_game(game_id)

    win = key_found and target == 1
    lose = energy <= 0

    return jsonify({"game": game, "messages": messages, "win": win, "lose": lose})

@app.route('/api/trade', methods=['POST'])
def trade():
    data = request.json
    game_id = data['game_id']
    amount = data['amount']

    game = get_game(game_id)
    if amount > game['money']:
        return jsonify({"error": "Not enough money"}), 400

    new_money = game['money'] - amount
    new_energy = game['energy'] + amount * 2

    update_game(game_id, new_money, new_energy, game['current_place'], game['key_found'])
    return jsonify({"game": get_game(game_id)})

if __name__ == '__main__':
    print("Running server at http://127.0.0.1:5000")
    app.run(debug=True)