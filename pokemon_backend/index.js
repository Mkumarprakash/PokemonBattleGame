const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// -------------------- SUPABASE SETUP -------------------- //
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

// -------------------- UTILITY FUNCTIONS -------------------- //
const getFactor = (attackerType, defenderType) => {
  const typeEffect = {
    fire: { fire: 1, water: 0.5, grass: 2 },
    water: { fire: 2, water: 1, grass: 0.5 },
    grass: { fire: 0.5, water: 2, grass: 1 },
  };
  return typeEffect[attackerType][defenderType] || 1;
};

const simulateBattle = (team1, team2) => {
  let t1 = team1.pokemons.map(p => ({ ...p, currentLife: p.life }));
  let t2 = team2.pokemons.map(p => ({ ...p, currentLife: p.life }));

  const battleLog = [];

  while (t1.length > 0 && t2.length > 0) {
    const p1 = t1[0];
    const p2 = t2[0];

    const factor1 = getFactor(p1.type, p2.type);
    const factor2 = getFactor(p2.type, p1.type);

    p1.currentLife -= p2.power * factor2;
    p2.currentLife -= p1.power * factor1;

    battleLog.push({
      p1: { name: p1.name, remainingLife: p1.currentLife < 0 ? 0 : p1.currentLife },
      p2: { name: p2.name, remainingLife: p2.currentLife < 0 ? 0 : p2.currentLife },
    });

    if (p1.currentLife <= 0) t1.shift();
    if (p2.currentLife <= 0) t2.shift();
  }

  const winner = t1.length > 0 ? team1.team_name : team2.team_name;

  return { winner, battleLog };
};

// -------------------- API ROUTES -------------------- //

// Get all Pokémon
app.get('/pokemon', async (req, res) => {
  try {
    const { data, error } = await supabase.from('pokemon').select('*');
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create Team
app.post('/team', async (req, res) => {
  try {
    const { teamName, pokemons } = req.body;
    if (!teamName || !Array.isArray(pokemons) || pokemons.length !== 6) {
      return res.status(400).json({ error: "Team must have a name and 6 Pokémon IDs" });
    }

    const { data: teamData, error: teamError } = await supabase
      .from('team')
      .insert([{ team_name: teamName }])
      .select()
      .single();
    if (teamError) throw teamError;

    const teamPokemonRows = pokemons.map(pokemon_id => ({
      team_id: teamData.id,
      pokemon_id
    }));

    const { error: tpError } = await supabase.from('team_pokemon').insert(teamPokemonRows);
    if (tpError) throw tpError;

    res.json({ message: "Team created successfully", team: teamData });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all Teams with Pokémon
app.get('/teams', async (req, res) => {
  try {
    const { data: teams, error: teamError } = await supabase.from('team').select('*');
    if (teamError) throw teamError;

    const teamsWithPokemons = await Promise.all(
      teams.map(async team => {
        const { data: pokemons } = await supabase
          .from('team_pokemon')
          .select(`pokemon_id, pokemon(name,type,power,life)`)
          .eq('team_id', team.id);
        return { ...team, pokemons: pokemons.map(p => p.pokemon) };
      })
    );

    res.json(teamsWithPokemons);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Battle Endpoint
app.post('/battle', async (req, res) => {
  try {
    const { team1Id, team2Id } = req.body;
    if (!team1Id || !team2Id) return res.status(400).json({ error: "team1Id and team2Id required" });

    const fetchTeam = async teamId => {
      const { data: team } = await supabase.from('team').select('*').eq('id', teamId).single();
      if (!team) return null;
      const { data: pokemons } = await supabase
        .from('team_pokemon')
        .select(`pokemon_id, pokemon(name,type,power,life)`)
        .eq('team_id', teamId);
      return { ...team, pokemons: pokemons.map(p => p.pokemon) };
    };

    const team1 = await fetchTeam(team1Id);
    const team2 = await fetchTeam(team2Id);
    if (!team1 || !team2) return res.status(404).json({ error: "Team(s) not found" });

    const battleResult = simulateBattle(team1, team2);

    res.json({
      message: "Battle finished!",
      winner: battleResult.winner,
      rounds: battleResult.battleLog,
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start Server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
