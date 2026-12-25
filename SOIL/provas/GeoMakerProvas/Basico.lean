/-
GeoMaker Solo: provas das contas do laudo.
Autor do projeto: Prof. Marcelo Claro Laranjeira (ORCID 0000-0001-8996-2887).

Os resultados valem para qualquer corpo ordenado: nos racionais (onde estão todos os números que o
aplicativo recebe) as mesmas definições são executadas em `Paridade.lean`; nos reais, são teoremas.
-/
import Mathlib.Tactic

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- `limitar` de agua.js: `Math.min(Math.max(x, a), b)`. -/
def limitar (x a b : K) : K := min (max x a) b

omit [Field K] [IsStrictOrderedRing K] in
/-- O valor limitado fica sempre entre os dois limites. -/
theorem limitar_entre {a b : K} (h : a ≤ b) (x : K) : a ≤ limitar x a b ∧ limitar x a b ≤ b :=
  ⟨le_min (le_max_right _ _) h, min_le_right _ _⟩

omit [Field K] [IsStrictOrderedRing K] in
lemma limitar_dentro {x a b : K} (h1 : a ≤ x) (h2 : x ≤ b) : limitar x a b = x := by
  simp [limitar, h1, h2]

/-- `extremos` de agua.js: menor e maior valor da função nas pontas e nas dobras internas do intervalo. -/
def extremos (f : K → K) (lo hi : K) (dobras : List K) : K × K :=
  let v := (dobras.filter (fun x => decide (lo < x) && decide (x < hi))).map f
  (v.foldl min (min (f lo) (f hi)), v.foldl max (max (f lo) (f hi)))

omit [Field K] [IsStrictOrderedRing K] in
lemma foldl_min_igual {m : K} : ∀ {l : List K}, (∀ x ∈ l, m ≤ x) → l.foldl min m = m
  | [], _ => rfl
  | x :: l, h => by
    have hx : m ≤ x := h x (by simp)
    simp only [List.foldl_cons, min_eq_left hx]
    exact foldl_min_igual (fun y hy => h y (by simp [hy]))

omit [Field K] [IsStrictOrderedRing K] in
lemma foldl_max_igual {m : K} : ∀ {l : List K}, (∀ x ∈ l, x ≤ m) → l.foldl max m = m
  | [], _ => rfl
  | x :: l, h => by
    have hx : x ≤ m := h x (by simp)
    simp only [List.foldl_cons, max_eq_left hx]
    exact foldl_max_igual (fun y hy => h y (by simp [hy]))

omit [Field K] [IsStrictOrderedRing K] in
/-- Se a função não decresce no intervalo, os extremos calculados pelo aplicativo são os valores nas pontas. -/
theorem extremos_de_crescente {f : K → K} {lo hi : K} (h : lo ≤ hi)
    (cresce : ∀ x y, lo ≤ x → x ≤ y → y ≤ hi → f x ≤ f y) (dobras : List K) :
    extremos f lo hi dobras = (f lo, f hi) := by
  have h0 : f lo ≤ f hi := cresce lo hi le_rfl h le_rfl
  have dentro : ∀ y ∈ (dobras.filter (fun x => decide (lo < x) && decide (x < hi))).map f,
      f lo ≤ y ∧ y ≤ f hi := by
    intro y hy
    simp only [List.mem_map, List.mem_filter, Bool.and_eq_true, decide_eq_true_eq] at hy
    obtain ⟨x, ⟨_, hx1, hx2⟩, rfl⟩ := hy
    exact ⟨cresce lo x le_rfl hx1.le hx2.le, cresce x hi hx1.le hx2.le le_rfl⟩
  simp only [extremos, min_eq_left h0, max_eq_right h0]
  rw [foldl_min_igual (fun y hy => (dentro y hy).1), foldl_max_igual (fun y hy => (dentro y hy).2)]

omit [Field K] [IsStrictOrderedRing K] in
/-- Se a função não cresce no intervalo, os extremos trocam de ponta: o menor valor é o do fim. -/
theorem extremos_de_decrescente {f : K → K} {lo hi : K} (h : lo ≤ hi)
    (decresce : ∀ x y, lo ≤ x → x ≤ y → y ≤ hi → f y ≤ f x) (dobras : List K) :
    extremos f lo hi dobras = (f hi, f lo) := by
  have h0 : f hi ≤ f lo := decresce lo hi le_rfl h le_rfl
  have dentro : ∀ y ∈ (dobras.filter (fun x => decide (lo < x) && decide (x < hi))).map f,
      f hi ≤ y ∧ y ≤ f lo := by
    intro y hy
    simp only [List.mem_map, List.mem_filter, Bool.and_eq_true, decide_eq_true_eq] at hy
    obtain ⟨x, ⟨_, hx1, hx2⟩, rfl⟩ := hy
    exact ⟨decresce x hi hx1.le hx2.le le_rfl, decresce lo x le_rfl hx1.le hx2.le⟩
  simp only [extremos, min_eq_right h0, max_eq_left h0]
  rw [foldl_min_igual (fun y hy => (dentro y hy).1), foldl_max_igual (fun y hy => (dentro y hy).2)]

end GeoMaker
