# Instrukcje dla frontendu (Angular) — integracja z nowym backendem

> **Uwaga:** Backend akceptuje CORS z `http://localhost:4200` i `http://127.0.0.1:4200`.
> Jeśli Angular chodzi na innym porcie, ustaw `CORS_ORIGIN` w `.env` backendu.

## 1. Auth — sesja HTTP-only cookie

Backend używa `express-session` z `connect-pg-simple`. Sesja jest przechowywana w HTTP-only cookie — Angular nie musi nic robić z cookie, tylko wysyłać `withCredentials: true`.

### Endpointy

| Metoda | Endpoint | Body | Response | Uwagi |
|--------|----------|------|----------|-------|
| `POST` | `/api/auth/register` | `{ email, password }` | `201 — { user: { id, email } }` | Automatycznie zakłada sesję; email zapisany lowercase |
| `POST` | `/api/auth/login` | `{ email, password }` | `{ user: { id, email } }` | Automatycznie zakłada sesję; email case-insensitive |
| `POST` | `/api/auth/logout` | — | `{ ok: true }` | Niszczy sesję |
| `GET` | `/api/me` | — | `{ user: { id, email } }` | Wymaga auth, zwraca 401 jeśli nie zalogowany |
| `PUT` | `/api/auth/password` | `{ currentPassword, newPassword }` | `{ ok: true }` | Wymaga auth; zmiana hasła zalogowanego usera |
| `POST` | `/api/auth/forgot-password` | `{ email }` | `{ ok: true }` | Publiczny; zawsze 200 — brak enumeracji emaili |
| `POST` | `/api/auth/reset-password` | `{ token, newPassword }` | `{ ok: true }` | Publiczny; token jednorazowy, ważny 1h |

### Zmiany w Angular

1. **Wszystkie requesty** do backendu muszą mieć `withCredentials: true` (lub `{ credentials: 'include' }` dla fetch).
2. **AgentApiService** — URL z environment/proxy, nie hardcoded.
3. **Auth guard** — przed wejściem do chat sprawdź `GET /api/me`. Jeśli 401 → redirect do login.
4. **Interceptor** — dodaj globalnie `withCredentials` do `HttpClient`:

```typescript
// app.module.ts lub standalone config
provideHttpClient(withCredentials())
```

### 1A. Zmiana i reset hasła — nowe endpointy (od 2026-10-06)

> Źródło kontraktów: [`src/auth/routes.ts`](src/auth/routes.ts), [`src/auth/middleware.ts`](src/auth/middleware.ts), [`src/email/service.ts`](src/email/service.ts), testy w [`src/auth/routes.spec.ts`](src/auth/routes.spec.ts).

#### `PUT /api/auth/password` — zmiana hasła (wymaga sesji)

- **Body:** `{ currentPassword: string, newPassword: string }`
- **Sukces:** `200 — { ok: true }` — sesja pozostaje aktywna, nie trzeba logować się ponownie.
- **Błędy:**

  | Status | Body `{ error }` | Znaczenie |
  |--------|------------------|-----------|
  | 401 | `"Unauthorized"` | Brak/nieaktywna sesja — przekieruj na login |
  | 401 | `"Current password is incorrect"` | Obecne hasło nie pasuje |
  | 400 | `"Current password is required"` / `"New password is required"` | Brak pola w body |

- Backend **nie waliduje** długości/siły nowego hasła — walidację robi FE (np. min 8 znaków, komunikat po stronie formularza).

#### `POST /api/auth/forgot-password` — wyślij link resetujący (publiczny)

- **Body:** `{ email: string }`
- **Sukces:** `200 — { ok: true }` — **zawsze**, nawet gdy email nie istnieje (ochrona przed enumeracją). FE zawsze pokazuje "Sprawdź skrzynkę".
- **Błąd:** `400 — { error: "Email is required" }`
- **Działanie:** email normalizowany do lowercase; jeśli user istnieje — backend generuje token (UUID, ważny 1h), zapisuje go i wysyła email z linkiem.
- **Link resetujący:** `{APP_URL}/reset-password?token={token}` — domyślnie `http://localhost:4200/reset-password?token=...`. W dev (`NODE_ENV !== production`) link jest **logowany do konsoli backendu** zamiast wysłany — do testów można go stamtąd skopiować.

#### `POST /api/auth/reset-password` — ustaw nowe hasło (publiczny)

- **Body:** `{ token: string, newPassword: string }`
- **Sukces:** `200 — { ok: true }` — token oznaczony jako użyty (jednorazowy). Sesja **nie jest** zakładana — user loguje się nowym hasłem.
- **Błędy:**

  | Status | Body `{ error }` | Znaczenie |
  |--------|------------------|-----------|
  | 400 | `"Token is required"` | Brak tokena |
  | 400 | `"New password is required"` | Brak nowego hasła |
  | 400 | `"Invalid or expired token"` | Token nie istnieje, wygasł (1h) lub już użyty |

#### Co zrobić w Angular

1. **Route `/reset-password`** — czyta `token` z query parama (`ActivatedRoute.queryParamMap`), pola hasło + potwierdzenie → `POST /api/auth/reset-password`.
2. **Route `/forgot-password`** — pole email → `POST /api/auth/forgot-password`; po wysłaniu zawsze komunikat "Sprawdź skrzynkę" + link powrotu do loginu. Link "Zapomniałem hasła?" na stronie logowania.
3. **ResetPasswordPage stany:** formularz → sukces (redirect na login z informacją) / błąd `Invalid or expired token` (stan "link wygasł lub już użyty" + przycisk "Wyślij nowy link" prowadzący do `/forgot-password`).
4. **ChangePassword** — sekcja w Settings: `currentPassword` + `newPassword` (+ potwierdzenie) → `PUT /api/auth/password`; na 401 pokaż komunikat o błędnym obecnym haśle, na 200 informację o sukcesie.
5. **Auth guard** — `PUT /api/auth/password` i pozostałe wymagające auth endpointy zwracają `401 { error: "Unauthorized" }` bez sesji; traktuj tak samo jak 401 z `/api/me` (redirect na login).

#### Przepływ resetu hasła

```mermaid
sequenceDiagram
    participant U as Użytkownik
    participant F as Frontend Angular
    participant API as Backend API

    U->>F: Klik Zapomniałem hasła
    F->>API: POST /api/auth/forgot-password email
    API-->>F: 200 ok true zawsze
    F-->>U: Sprawdź skrzynkę email

    U->>F: Klik link /reset-password token
    F->>API: POST /api/auth/reset-password token newPassword
    alt Token niepoprawny lub wygasły
        API-->>F: 400 Invalid or expired token
        F-->>U: Pokaż stan błędu linku + wyślij nowy link
    else Token poprawny
        API-->>F: 200 ok true
        F-->>U: Przekieruj na login, hasło zmienione
    end
```

## 2. Chat — zmiany w ChatRequestBody

`domainState` jest teraz **opcjonalne** w `ChatRequestBody`. Jeśli nie jest wysłane, backend używa domyślnego stanu:

```typescript
interface ChatRequestBody {
  type: "message" | "resume";
  threadId: string;
  text: string;
  domainState?: DomainState;  // ← teraz optional
  lessonMode: boolean;
}
```

### Co zmienić w Angular

1. Wysyłaj `domainState` tylko jeśli go masz (np. przy resume). Przy pierwszym message możesz pominąć.
2. `threadId` jest teraz walidowany — jeśli podasz threadId innego usera, dostaniesz 403.
3. Jeśli podasz nowy threadId (nieistniejący), backend automatycznie utworzy wątek i przypisze do ciebie.

## 3. OpenRouter credentials — nowe endpointy

| Metoda | Endpoint | Body | Response | Uwagi |
|--------|----------|------|----------|-------|
| `PUT` | `/api/credentials/openrouter` | `{ apiKey: string }` | `{ ok: true }` | Zapisuje zaszyfrowany klucz |
| `GET` | `/api/credentials/openrouter/status` | — | `{ configured: boolean }` | Sprawdza czy klucz istnieje |
| `DELETE` | `/api/credentials/openrouter` | — | `{ ok: true }` | Usuwa klucz |

### UI do zrobienia

- **Settings page** — formularz do wprowadzenia klucza OpenRouter
- **Status indicator** — pokaż czy klucz jest skonfigurowany
- **Warning** — jeśli nie ma klucza, chat nie zadziała (backend zwróci error)

## 4. Progress — nowe endpointy

| Metoda | Endpoint | Body | Response | Uwagi |
|--------|----------|------|----------|-------|
| `GET` | `/api/progress` | — | `{ progress: LessonProgress[] }` | Lista wszystkich lekcji usera |
| `GET` | `/api/progress/:lessonId` | — | `{ progress: LessonProgress }` | Stan konkretnej lekcji |
| `PUT` | `/api/progress/:lessonId` | `{ status?, currentStep?, data? }` | `{ ok: true }` | Upsert — tworzy lub aktualizuje |
| `POST` | `/api/progress/exercises/result` | `{ lessonId, exerciseId, result }` | `{ ok: true }` | Zapis wyniku ćwiczenia |
| `GET` | `/api/progress/exercises/history` | `?limit=50` | `{ history: ExerciseResult[] }` | Historia wyników |

### Zasada

**Agent nie zapisuje do DB.** To Angular wysyła progress po otrzymaniu `DomainCommand` od agenta.

Przepływ:
1. Agent emituje `{ type: "domain-command", command: { type: "start-exercise", ... } }`
2. Angular wyświetla ćwiczenie
3. Po zakończeniu ćwiczenia Angular wysyła `POST /api/progress/exercises/result`
4. Po zmianie statusu lekcji Angular wysyła `PUT /api/progress/:lessonId`

## 5. AgentApiService — konfiguracja

```typescript
@Injectable({ providedIn: 'root' })
export class AgentApiService {
  private baseUrl = environment.apiUrl; // z environment, nie hardcoded

  constructor(private http: HttpClient) {}

  chat(body: ChatRequestBody): Observable<ChatResponseEvent> {
    // Użyj fetch z credentials: 'include' dla SSE/ndjson
    // lub HttpCLient z withCredentials
  }

  // Auth
  register(email: string, password: string) { ... }
  login(email: string, password: string) { ... }
  logout() { ... }
  getMe() { ... }

  // Password management
  changePassword(currentPassword: string, newPassword: string) { ... }  // PUT /api/auth/password
  requestPasswordReset(email: string) { ... }                           // POST /api/auth/forgot-password
  resetPassword(token: string, newPassword: string) { ... }             // POST /api/auth/reset-password

  // Credentials
  saveOpenRouterKey(apiKey: string) { ... }
  getOpenRouterStatus() { ... }
  deleteOpenRouterKey() { ... }

  // Progress
  getProgress() { ... }
  getLessonProgress(lessonId: string) { ... }
  updateLessonProgress(lessonId: string, data: any) { ... }
  saveExerciseResult(lessonId: string, exerciseId: string, result: any) { ... }
  getExerciseHistory(limit?: number) { ... }
}
```

## 6. Podsumowanie zmian po stronie Angular

| Obszar | Zmiana |
|--------|--------|
| **HttpClient** | Dodać `withCredentials()` globalnie |
| **AgentApiService** | URL z environment, dodać metody auth + credentials + progress |
| **Auth guard** | Sprawdzać `GET /api/me` przed chatem |
| **Login/Register page** | Nowe UI (lub przerobić istniejące na nowe endpointy); register zwraca 201, email traktowany case-insensitive |
| **Change password** | Sekcja w Settings — `PUT /api/auth/password` |
| **Forgot password** | Link na loginie + page `/forgot-password` — `POST /api/auth/forgot-password`, zawsze komunikat sukcesu |
| **Reset password** | Nowe route `/reset-password` z `?token=` — `POST /api/auth/reset-password`, obsłuż błąd wygasłego tokena |
| **Settings page** | Nowe UI dla klucza OpenRouter |
| **Progress tracking** | Wysyłać `PUT /api/progress/:lessonId` po każdej zmianie |
| **Exercise results** | Wysyłać `POST /api/progress/exercises/result` po ćwiczeniu |
| **Chat** | `domainState` optional, wysyłać z `credentials: 'include'` |