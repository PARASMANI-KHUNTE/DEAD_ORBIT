using System.Collections;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace DeadOrbit
{
    public enum GameState
    {
        Menu,
        Playing,
        Paused,
        Death,
        Victory
    }

    public class GameManager : MonoBehaviour
    {
        public static GameManager Instance { get; private set; }

        [Header("State")]
        public GameState CurrentState { get; private set; } = GameState.Playing;

        [Header("Level 3 Countdown")]
        [SerializeField] private bool useCountdown = false;
        [SerializeField] private float countdownSeconds = 90f;

        [Header("References")]
        [SerializeField] private PlayerController player;

        private Vector3 activeCheckpoint;
        private float elapsedTime;
        private float remainingCountdown;
        private const string BestTimeKey = "DEAD_ORBIT_BEST_TIME";

        public float ElapsedTime => elapsedTime;
        public float RemainingCountdown => remainingCountdown;
        public bool UseCountdown => useCountdown;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
        }

        private void Start()
        {
            if (player != null)
            {
                activeCheckpoint = player.transform.position;
            }
            remainingCountdown = countdownSeconds;
        }

        private void Update()
        {
            if (CurrentState != GameState.Playing) return;

            elapsedTime += Time.deltaTime;

            if (useCountdown)
            {
                remainingCountdown -= Time.deltaTime;
                if (remainingCountdown <= 0f)
                {
                    remainingCountdown = 0f;
                    TriggerDeath();
                }
            }
        }

        public void SetCheckpoint(Vector3 position)
        {
            activeCheckpoint = position;
        }

        public void TriggerDeath()
        {
            if (CurrentState != GameState.Playing) return;
            StartCoroutine(RespawnRoutine());
        }

        private IEnumerator RespawnRoutine()
        {
            CurrentState = GameState.Death;
            yield return new WaitForSeconds(1f);

            if (player != null)
            {
                player.Teleport(activeCheckpoint);
            }
            if (useCountdown && remainingCountdown <= 0f)
            {
                remainingCountdown = countdownSeconds;
            }
            CurrentState = GameState.Playing;
        }

        public void SetPaused(bool paused)
        {
            if (CurrentState == GameState.Victory || CurrentState == GameState.Death) return;
            CurrentState = paused ? GameState.Paused : GameState.Playing;
            Time.timeScale = paused ? 0f : 1f;
        }

        public void TriggerVictory()
        {
            CurrentState = GameState.Victory;
            float best = PlayerPrefs.GetFloat(BestTimeKey, float.MaxValue);
            if (elapsedTime < best)
            {
                PlayerPrefs.SetFloat(BestTimeKey, elapsedTime);
                PlayerPrefs.Save();
            }
        }

        public void LoadScene(string sceneName)
        {
            Time.timeScale = 1f;
            SceneManager.LoadScene(sceneName);
        }

        public float GetBestTime()
        {
            return PlayerPrefs.GetFloat(BestTimeKey, 0f);
        }
    }
}
