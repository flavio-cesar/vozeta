package android.content;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
public class Context {
    public static final int MODE_PRIVATE = 0;
    static final Map<String, SharedPreferences> COFRES = new ConcurrentHashMap<>();
    static final Map<Class<?>, Object> SERVICOS = new ConcurrentHashMap<>();
    public Context getApplicationContext() { return this; }
    public SharedPreferences getSharedPreferences(String n, int m) { return COFRES.computeIfAbsent(n, k -> new SharedPreferences()); }
    @SuppressWarnings("unchecked") public <T> T getSystemService(Class<T> c) {
        return (T) SERVICOS.computeIfAbsent(c, k -> { try { return c.getDeclaredConstructor().newInstance(); } catch (Exception e) { throw new RuntimeException(e); } });
    }
    public String getString(int i) { return "texto " + i; }
    public int getColor(int i) { return i; }
}
