// Variables minimales pour démarrer l'app en test (aucun appel réseau n'est fait : Supabase est simulé).
process.env.SUPABASE_URL = 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
process.env.NODE_ENV = 'test';
