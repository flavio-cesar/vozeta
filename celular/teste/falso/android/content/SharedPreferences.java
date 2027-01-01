package android.content;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
public class SharedPreferences {
    final Map<String, Object> m = new ConcurrentHashMap<>();
    public boolean contains(String k) { return m.containsKey(k); }
    public String getString(String k, String p) { return (String) m.getOrDefault(k, p == null ? null : p); }
    public int getInt(String k, int p) { return (Integer) m.getOrDefault(k, p); }
    public long getLong(String k, long p) { return (Long) m.getOrDefault(k, p); }
    public Editor edit() { return new Editor(); }
    public class Editor {
        final Map<String, Object> n = new HashMap<>();
        boolean limpa;
        public Editor clear() { limpa = true; return this; }
        public Editor putString(String k, String v) { n.put(k, v); return this; }
        public Editor putInt(String k, int v) { n.put(k, v); return this; }
        public Editor putLong(String k, long v) { n.put(k, v); return this; }
        public boolean commit() { if (limpa) m.clear(); m.putAll(n); return true; }
        public void apply() { commit(); }
    }
}
