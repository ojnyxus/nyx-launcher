'use strict';
// Defaults for the NYX platform (Supabase). Fill these in before building the .exe so users need no setup;
// both values are PUBLIC (the anon key is meant to ship in clients). Users can still override them in Settings.
module.exports = {
  supabaseUrl: '',   // e.g. 'https://abcdefghijkl.supabase.co'
  anonKey: '',       // Supabase "anon" / "publishable" key
};
