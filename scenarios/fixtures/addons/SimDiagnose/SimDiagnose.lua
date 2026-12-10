-- Mistakes made on purpose, each on a line of its own that scenarios/diagnostics.lua names
local _, namespace = ...

SimDiagnoseDB = SimDiagnoseDB or {} -- fine: its saved variable
SLASH_SIMDIAGNOSE1 = "/simdiagnose" -- fine: a slash command's name
SimDiagnose = namespace -- fine: its own namespace
counter = 0 -- a forgotten local
SharedOptions = {} -- a global another addon may share

-- The game's function replaced (hooksecurefunc was meant)
GetLocale = function()
    return "enUS"
end

-- A protected frame (SecureActionButtonTemplate), hidden by this addon's code when asked: refused in combat
local secure = CreateFrame("Button", "SimDiagnoseSecure", UIParent, "SecureActionButtonTemplate")
secure:SetSize(40, 40)
secure:SetPoint("CENTER")
function namespace.HideSecure()
    secure:Hide()
end

-- Frames that do not show: one hidden, one never placed
local hidden = CreateFrame("Frame", "SimDiagnoseHidden", UIParent)
hidden:SetSize(100, 100)
hidden:SetPoint("CENTER")
hidden:Hide()
local unplaced = CreateFrame("Frame", "SimDiagnoseUnplaced", UIParent)
unplaced:SetSize(100, 100)

-- A stand-in of the simulator's reached
-- (not a tail call: one leaves no line of the addon on the stack to find)
function namespace.CountPets()
    local count = C_PetJournal.GetNumPets()
    return count
end

-- A busy OnUpdate that makes garbage each frame
local busy = CreateFrame("Frame")
busy:SetScript("OnUpdate", function()
    local made = {}
    for index = 1, 200 do
        made[index] = { index }
    end
    namespace.made = #made
end)
