# Be sure to restart your server when you modify this file.

# Configure parameters to be filtered from the log file. Use this to limit dissemination of
# sensitive information. See the ActiveSupport::ParameterFilter documentation for supported
# notations and behaviors.
Rails.application.config.filter_parameters += [
  :passw, :secret, :token, :_key, :crypt, :salt, :certificate, :otp, :ssn,
  :email, :phone, :first_name, :last_name, :instagram, :tiktok, :other_buddies, :answers,
  # Free text that holds a racer's email or name: staff search boxes, feedback and bonus pass notes.
  # Anchored: a bare :q would mask every key containing "q". The prefix lets nested keys match too.
  /(\A|\.)(q|recipient|message|note)\z/
]
